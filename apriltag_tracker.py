import cv2
from apriltag import apriltag
import numpy as np
import base64
import time
import sys
import threading


class AprilTagTracker:
    # States for patrol mode
    STATE_IDLE = "idle"
    STATE_APPROACHING = "approaching"
    STATE_ARRIVED = "arrived"
    STATE_TURNING = "turning"
    STATE_SCANNING = "scanning"

    # Play / おにごっこ roles
    ROLE_CHASE = "chase"  # Watney is oni — chase Shun-chan
    ROLE_FLEE = "flee"    # Shun-chan is oni — Watney runs away

    def __init__(self, config, motorController):
        self.motorController = motorController
        self.running = False

        atConfig = config["APRILTAG"]
        self.tagFamily = atConfig.get("TagFamily", "tag36h11")
        self.width = int(atConfig.get("Width", "640"))
        self.height = int(atConfig.get("Height", "480"))
        self.stopThreshold = float(atConfig.get("StopThreshold", "0.017"))
        self.slowApproach = atConfig.getboolean("SlowApproach", True)
        self.searchTimeout = float(atConfig.get("SearchTimeoutS", "30"))
        self.arrivedPause = float(atConfig.get("ArrivedPauseS", "2.0"))
        self.searchTurnSpeed = int(atConfig.get("SearchTurnSpeed", "28"))
        self.turnStepS = float(atConfig.get("TurnStepS", "0.5"))
        self.scanPauseS = float(atConfig.get("ScanPauseS", "1.5"))
        # Play mode / おにごっこ (tag 13 = Shun-chan)
        self.playTagId = int(atConfig.get("PlayTagId", "13"))
        # Larger area = closer. Near = stop advancing; Far = chase again.
        self.followNearArea = float(atConfig.get("FollowNearArea", str(self.stopThreshold)))
        self.followFarArea = float(atConfig.get("FollowFarArea", "0.006"))
        self.followTooCloseArea = float(atConfig.get("FollowTooCloseArea", str(self.followNearArea * 1.6)))
        # Catch: register before ramming the marker (too large → blur/lost)
        self.catchArea = float(atConfig.get("CatchArea", "0.035"))
        self.catchPauseS = float(atConfig.get("CatchPauseS", "3.5"))
        self.catchGraceS = float(atConfig.get("CatchGraceS", "3.0"))
        # After role switch: wait this long before catch can re-arm
        self.catchRoundDelayS = float(atConfig.get("CatchRoundDelayS", "5.0"))
        self.catchHoldFrames = int(atConfig.get("CatchHoldFrames", "2"))
        # Start slowing when tag reaches this size
        self.catchApproachArea = float(atConfig.get("CatchApproachArea", "0.018"))
        # Stop driving forward (center only) above this size
        self.catchCreepArea = float(atConfig.get("CatchCreepArea", "0.028"))
        # If tag vanishes right after being this close, count as catch
        self.catchLostGraceS = float(atConfig.get("CatchLostGraceS", "1.0"))
        # Must separate to this size (or lose tag) before next catch is allowed
        self.catchResetArea = float(atConfig.get("CatchResetArea", "0.012"))

        self.detector = apriltag(self.tagFamily)
        self.lastDetection = None
        self._manualOverrideUntil = 0

        # Patrol mode
        self.patrolRoute = []
        self.patrolIndex = 0
        self.patrolState = self.STATE_IDLE
        self._stateStartTime = 0
        self._searchStartTime = 0
        self._targetId = None
        self._playMode = False
        self._playRole = self.ROLE_CHASE
        self._catchFreezeUntil = 0
        self._catchReadyAt = 0
        self._catchCloseFrames = 0
        self._catchArmed = True
        self._needsSeparation = False
        self._lastSeenArea = 0.0
        self._lastSeenAt = 0.0
        # Phrases for Grok Voice Agent (drained via getStatus → browser)
        self._announceQueue = []

        # Background search thread
        self._searchThread = None
        self._searchStop = threading.Event()
        self._lostCount = 0
        self._lostThreshold = 3  # frames before declaring tag lost
        self._frameBusy = False

    def start(self):
        if self.running:
            return
        self.running = True
        self.lastDetection = None
        self.patrolRoute = []
        self.patrolState = self.STATE_IDLE
        self._targetId = None
        self._playMode = False
        print("AprilTag tracker started")

    def startPatrol(self, route):
        if not route:
            return
        self._stopSearchCycle()
        self.running = True
        self._playMode = False
        self.patrolRoute = route
        self.patrolIndex = 0
        self._setTarget(self.patrolRoute[0])
        print(f"Patrol started: route={route}")

    def startPlayMode(self, tagId=None, role=None):
        """おにごっこ: chase (Watney=oni) or flee (Shun-chan=oni). No spin-search."""
        if tagId is None:
            tagId = self.playTagId
        if role not in (self.ROLE_CHASE, self.ROLE_FLEE):
            role = self.ROLE_CHASE
        already_playing = self.running and self._playMode
        self._stopSearchCycle()
        self.running = True
        self._playMode = True
        self._playRole = role
        self._catchFreezeUntil = 0
        self._catchCloseFrames = 0
        self._catchReadyAt = time.time() + self.catchGraceS
        self._catchArmed = False
        self._needsSeparation = False  # 開始時は時間待ちだけでOK
        self._lastSeenArea = 0.0
        self._lastSeenAt = 0.0
        self.patrolRoute = []
        self.patrolIndex = 0
        self.patrolState = self.STATE_APPROACHING
        self._targetId = int(tagId)
        self._searchStartTime = time.time()
        self.lastDetection = None
        self._lostCount = 0
        self.motorController.setBearing("0", False)
        # 二重開始で開始セリフが二重にならないようにする
        if not already_playing:
            self._announceRole(intro=True)
        print(f"Play/onigokko started: tag={self._targetId} role={role}")

    def setPlayRole(self, role):
        if role not in (self.ROLE_CHASE, self.ROLE_FLEE):
            return
        self._playRole = role
        self._catchFreezeUntil = 0
        self._catchCloseFrames = 0
        self._catchReadyAt = time.time() + self.catchRoundDelayS
        self._catchArmed = False
        self._needsSeparation = True
        self._lastSeenArea = 0.0
        self._lastSeenAt = 0.0
        self.motorController.setBearing("0", False)
        print(f"Play role -> {role}")

    def _announceRole(self, intro=False):
        """Only the start line when beginning chase; no other play lines."""
        if intro and self._playRole == self.ROLE_CHASE:
            self._speak("おにごっこをはじめるよ！おにはぼくだよ")

    def _speak(self, text):
        """Queue a line for the browser voice agent to speak (dedupe)."""
        if not text:
            return
        # 同じ文言をキューに重ねない
        if text in self._announceQueue:
            return
        self._announceQueue.append(text)
        print(f"Play announce queued: '{text}'", flush=True)

    def _setTarget(self, tagId):
        self._targetId = tagId
        self._searchStartTime = time.time()
        self.lastDetection = None
        self._startSearchCycle()
        print(f"Patrol: seeking tag {tagId}")

    def _advancePatrol(self):
        self.patrolIndex += 1
        if self.patrolIndex >= len(self.patrolRoute):
            # All tags found - patrol complete
            print(f"Patrol: COMPLETE! All {len(self.patrolRoute)} tags found")
            self.patrolState = self.STATE_IDLE
            self._targetId = None
            self.running = False
            return
        nextId = self.patrolRoute[self.patrolIndex]
        self._targetId = nextId
        self._searchStartTime = time.time()
        self._startSearchCycle()
        print(f"Patrol: turning to find tag {nextId}")

    def _startSearchCycle(self):
        """Start the background turn/scan cycle thread."""
        self._stopSearchCycle()
        self._searchStop.clear()
        self._searchThread = threading.Thread(target=self._searchCycleLoop, daemon=True)
        self._searchThread.start()

    def _stopSearchCycle(self):
        """Stop the background turn/scan cycle thread."""
        self._searchStop.set()
        if self._searchThread is not None:
            self._searchThread.join(timeout=3)
            self._searchThread = None

    def _searchCycleLoop(self):
        """Background thread: alternates between turning and scanning."""
        try:
            while not self._searchStop.is_set():
                # TURNING phase
                self.patrolState = self.STATE_TURNING
                self._stateStartTime = time.time()
                speed = self.searchTurnSpeed
                self.motorController.setMotorDC(speed, -speed)
                print(f"Patrol: ROTATE START speed={speed}", flush=True)

                if self._searchStop.wait(self.turnStepS):
                    print("Patrol: search cycle stopped during turn", flush=True)
                    return

                # SCANNING phase: STOP motors
                self.motorController.setMotorDC(0, 0)
                self.patrolState = self.STATE_SCANNING
                self._stateStartTime = time.time()
                print(f"Patrol: MOTORS STOPPED, scanning for {self.scanPauseS}s", flush=True)

                if self._searchStop.wait(self.scanPauseS):
                    print("Patrol: search cycle stopped during scan", flush=True)
                    return
        except Exception as e:
            print(f"Patrol: search cycle CRASHED: {e}", flush=True)
            import traceback
            traceback.print_exc()

    def stop(self):
        if not self.running:
            return
        self.running = False
        self._stopSearchCycle()
        self.motorController.setBearing("0", False)
        self.lastDetection = None
        self.patrolRoute = []
        self.patrolState = self.STATE_IDLE
        self._targetId = None
        self._playMode = False
        self._catchFreezeUntil = 0
        print("AprilTag tracker stopped")

    def isRunning(self):
        return self.running

    def isPatrolling(self):
        return self.running and len(self.patrolRoute) > 0 and not self._playMode

    def isPlaying(self):
        return self.running and self._playMode

    def getStatus(self):
        completed = (not self.running and len(self.patrolRoute) > 0
                     and self.patrolIndex >= len(self.patrolRoute) and not self._playMode)
        oni = "watney" if self._playRole == self.ROLE_CHASE else "shun"
        announce = self._announceQueue.pop(0) if self._announceQueue else None
        return {
            "running": self.running,
            "patrolling": self.isPatrolling(),
            "playing": self.isPlaying(),
            "completed": completed,
            "state": self.patrolState,
            "targetId": self._targetId,
            "route": self.patrolRoute,
            "routeIndex": self.patrolIndex,
            "detection": self.lastDetection,
            "playTagId": self.playTagId,
            "role": self._playRole if self._playMode else None,
            "oni": oni if self._playMode else None,
            "catching": self._playMode and time.time() < self._catchFreezeUntil,
            "catchArmed": self._catchArmed if self._playMode else None,
            "announce": announce,
        }

    def getLastDetection(self):
        return self.lastDetection

    def onManualCommand(self):
        self._manualOverrideUntil = time.time() + 1.5

    def _isManualOverride(self):
        return time.time() < self._manualOverrideUntil

    def processFrame(self, imageBase64):
        if not self.running:
            return
        # バックログ防止（ボイスエージェント併用時のフレーム詰まり対策）
        if self._frameBusy:
            return
        self._frameBusy = True
        try:
            imgData = base64.b64decode(imageBase64)
            imgArray = np.frombuffer(imgData, dtype=np.uint8)
            frame = cv2.imdecode(imgArray, cv2.IMREAD_COLOR)
            if frame is None:
                return

            h, w = frame.shape[:2]
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            detections = self.detector.detect(gray)

            det_ids = [d['id'] for d in detections] if detections else []
            print(f"Frame: {w}x{h} tags={det_ids} target={self._targetId} state={self.patrolState}", flush=True)

            if self.isPlaying():
                self._processPlayFrame(detections, w, h)
            elif self.isPatrolling():
                self._processPatrolFrame(detections, w, h)
            else:
                self._processTrackFrame(detections, w, h)
        finally:
            self._frameBusy = False

    def _processTrackFrame(self, detections, w, h):
        if detections:
            best = max(detections, key=lambda d: self._tagArea(d))
            self._approachTag(best, w, h)
        else:
            if not self._isManualOverride():
                self.motorController.setBearing("0", False)
            self.lastDetection = None

    def _processPatrolFrame(self, detections, w, h):
        now = time.time()

        if self._isManualOverride():
            target = self._findTarget(detections)
            if target:
                self._updateDetectionInfo(target, w, h)
            return

        # While searching (TURNING or SCANNING), check if we found the target
        if self.patrolState in (self.STATE_TURNING, self.STATE_SCANNING):
            target = self._findTarget(detections)
            if target:
                # Found it! Stop search cycle, approach
                self._stopSearchCycle()
                self.motorController.setBearing("0", False)
                self.patrolState = self.STATE_APPROACHING
                self._stateStartTime = now
                # Wait briefly for rover to settle before approaching
                time.sleep(0.3)
                self._approachTag(target, w, h)
                print(f"Patrol: found tag {self._targetId}, approaching")
                return
            # During TURNING phase, don't do anything - frames are blurry
            if self.patrolState == self.STATE_TURNING:
                return

            # Overall search timeout
            totalSearchTime = now - self._searchStartTime
            if totalSearchTime > self.searchTimeout:
                self._stopSearchCycle()
                self._searchStartTime = now
                self._startSearchCycle()
                print(f"Patrol: search timeout for tag {self._targetId}, retrying")

        elif self.patrolState == self.STATE_APPROACHING:
            target = self._findTarget(detections)
            if target:
                self._lostCount = 0
                tagArea = self._tagArea(target)
                areaRatio = tagArea / (w * h)
                self._updateDetectionInfo(target, w, h)
                if areaRatio >= self.stopThreshold:
                    self.motorController.setBearing("0", False)
                    if self.patrolState != self.STATE_ARRIVED:
                        self.patrolState = self.STATE_ARRIVED
                        self._stateStartTime = now
                        print(f"Patrol: arrived at tag {self._targetId}")
                else:
                    self._approachTag(target, w, h)
            else:
                self._lostCount += 1
                print(f"Patrol: tag {self._targetId} not detected ({self._lostCount}/{self._lostThreshold})")
                if self._lostCount >= self._lostThreshold:
                    # Really lost the tag
                    self._lostCount = 0
                    self.motorController.setBearing("0", False)
                    self.patrolState = self.STATE_TURNING
                    self._searchStartTime = now
                    self.lastDetection = None
                    self._startSearchCycle()
                    print(f"Patrol: lost tag {self._targetId}, searching")

        elif self.patrolState == self.STATE_ARRIVED:
            elapsed = now - self._stateStartTime
            if elapsed >= self.arrivedPause:
                self._advancePatrol()

    def _processPlayFrame(self, detections, w, h):
        """おにごっこ: chase or flee; never spin-search when tag is lost."""
        now = time.time()

        if self._isManualOverride():
            target = self._findTarget(detections)
            if target:
                self._updateDetectionInfo(target, w, h)
            return

        # Freeze briefly after a catch (TTS + role switch)
        if now < self._catchFreezeUntil:
            self.motorController.setBearing("0", False)
            return

        # Ensure any leftover search spin from other modes is stopped
        if self.patrolState in (self.STATE_TURNING, self.STATE_SCANNING):
            self._stopSearchCycle()
            self.motorController.setBearing("0", False)
            self.patrolState = self.STATE_APPROACHING

        target = self._findTarget(detections)
        if target:
            self._lostCount = 0
            self.patrolState = self.STATE_APPROACHING
            frameArea = float(w * h)
            areaRatio = self._tagArea(target) / frameArea if frameArea else 0.0
            self._updateCatchArm(areaRatio=areaRatio, visible=True)
            if self._playRole == self.ROLE_FLEE:
                self._fleeTag(target, w, h)
            else:
                self._chaseTag(target, w, h)
        else:
            self._lostCount += 1
            self._updateCatchArm(areaRatio=None, visible=False)
            # 追うとき: マーカーに突っ込んで見失っても、直前が近ければつかまえた
            if (
                self._catchArmed
                and self._playRole == self.ROLE_CHASE
                and now >= self._catchReadyAt
                and self._lastSeenArea >= self.catchCreepArea
                and (now - self._lastSeenAt) <= self.catchLostGraceS
            ):
                self.motorController.setBearing("0", False)
                print(
                    f"Play: tag lost while close (area={self._lastSeenArea:.3f}) — catch",
                    flush=True,
                )
                self._onCaught()
                return
            if self._lostCount >= self._lostThreshold:
                self._lostCount = self._lostThreshold
                self.motorController.setBearing("0", False)
                self.lastDetection = None
                print(f"Play: tag {self._targetId} lost — waiting (no spin)")

    def _updateCatchArm(self, areaRatio=None, visible=False):
        """After role switch, wait then (if needed) require separation before catch."""
        if self._catchArmed:
            return
        if time.time() < self._catchReadyAt:
            return
        if not self._needsSeparation:
            self._catchArmed = True
            self._catchCloseFrames = 0
            print("Play: catch armed (round start)", flush=True)
            return
        if visible and areaRatio is not None:
            if areaRatio <= self.catchResetArea:
                self._catchArmed = True
                self._needsSeparation = False
                self._catchCloseFrames = 0
                print("Play: next round armed (separated)", flush=True)
            return
        if self._lostCount >= self._lostThreshold:
            self._catchArmed = True
            self._needsSeparation = False
            self._catchCloseFrames = 0
            print("Play: next round armed (tag lost)", flush=True)

    def _canCatch(self, areaRatio):
        """True only when round is armed and tag stays close."""
        if not self._catchArmed or time.time() < self._catchReadyAt:
            self._catchCloseFrames = 0
            return False
        if areaRatio >= self.catchArea:
            self._catchCloseFrames += 1
        else:
            self._catchCloseFrames = 0
        return self._catchCloseFrames >= self.catchHoldFrames

    def _onCaught(self):
        """Handle catch event, speak, then switch oni roles."""
        self.motorController.setBearing("0", False)
        self._catchCloseFrames = 0
        self._catchArmed = False
        self._needsSeparation = True
        self._lastSeenArea = 0.0
        self._lastSeenAt = 0.0
        self._catchFreezeUntil = time.time() + self.catchPauseS
        # 役交代後: 停止 + 数秒待ってから、離れて再アームするまで捕まえ無効
        self._catchReadyAt = self._catchFreezeUntil + self.catchRoundDelayS
        if self._playRole == self.ROLE_CHASE:
            self._playRole = self.ROLE_FLEE
            self._speak("つかまえたよ！次はワトニーが逃げるよ！")
            print("Play: Watney caught Shun — now fleeing")
        else:
            self._playRole = self.ROLE_CHASE
            self._speak("つかまっちゃったー")
            print("Play: Shun caught Watney — now chasing")

    def _chaseTag(self, detection, frameW, frameH):
        """Watney is oni: chase fast far away, slow/stop when close so tag stays visible."""
        frameArea = frameW * frameH
        tagArea = self._tagArea(detection)
        areaRatio = tagArea / frameArea
        center = detection['center']
        offset = (center[0] - frameW / 2) / (frameW / 2)

        self._updateDetectionInfo(detection, frameW, frameH)
        self._lastSeenArea = areaRatio
        self._lastSeenAt = time.time()

        if self._isManualOverride():
            return

        if self._canCatch(areaRatio):
            self._onCaught()
            return

        # かなり近い: 止まってつかまえる（その場旋回はしない）
        if areaRatio >= self.catchCreepArea:
            self.motorController.setBearing("0", False)
            print(f"Play chase: hold area={areaRatio:.3f}", flush=True)
            return

        # 斜め前進だけで追う（w/e のその場回転は使わない）
        slow = areaRatio >= self.catchApproachArea
        if offset < -0.15:
            bearing = "nw"
        elif offset > 0.15:
            bearing = "ne"
        else:
            bearing = "n"
        self.motorController.setBearing(bearing, slow)
        print(f"Play chase: bearing={bearing} slow={slow} area={areaRatio:.3f}", flush=True)

    def _fleeTag(self, detection, frameW, frameH):
        """Shun-chan is oni: run away; if too close, Watney is caught."""
        frameArea = frameW * frameH
        tagArea = self._tagArea(detection)
        areaRatio = tagArea / frameArea
        center = detection['center']
        offset = (center[0] - frameW / 2) / (frameW / 2)

        self._updateDetectionInfo(detection, frameW, frameH)
        self._lastSeenArea = areaRatio
        self._lastSeenAt = time.time()

        if self._isManualOverride():
            return

        if self._canCatch(areaRatio):
            self._onCaught()
            return

        # 後ろ／斜め後ろで逃げる（その場回転は使わない）
        if offset < -0.2:
            bearing = "se"
        elif offset > 0.2:
            bearing = "sw"
        else:
            bearing = "s"
        self.motorController.setBearing(bearing, False)
        print(f"Play flee: bearing={bearing} area={areaRatio:.3f}")

    def _findTarget(self, detections):
        if not detections:
            return None
        for d in detections:
            if d['id'] == self._targetId:
                return d
        # おにごっこ: 指定IDが無いときは一番大きいタグを追う
        if self._playMode:
            best = max(detections, key=lambda d: self._tagArea(d))
            if self._targetId != best['id']:
                print(f"Play: retarget {self._targetId} -> {best['id']}", flush=True)
                self._targetId = best['id']
            return best
        return None

    def _updateDetectionInfo(self, detection, frameW, frameH):
        tagArea = self._tagArea(detection)
        areaRatio = tagArea / (frameW * frameH)
        self.lastDetection = {
            "id": int(detection['id']),
            "center_x": round(detection['center'][0], 1),
            "center_y": round(detection['center'][1], 1),
            "area_ratio": round(areaRatio, 4),
        }

    def _tagArea(self, detection):
        corners = detection['lb-rb-rt-lt']
        n = len(corners)
        area = 0
        for i in range(n):
            j = (i + 1) % n
            area += corners[i][0] * corners[j][1]
            area -= corners[j][0] * corners[i][1]
        return abs(area) / 2.0

    def _approachTag(self, detection, frameW, frameH):
        frameArea = frameW * frameH
        tagArea = self._tagArea(detection)
        areaRatio = tagArea / frameArea
        tagId = detection['id']
        center = detection['center']

        self._updateDetectionInfo(detection, frameW, frameH)

        if self._isManualOverride():
            print(f"AprilTag {tagId}: detected (manual override active)")
            return

        if areaRatio >= self.stopThreshold:
            self.motorController.setBearing("0", False)
            print(f"AprilTag {tagId}: reached (area={areaRatio:.3f})")
            return

        centerX = center[0]
        offset = (centerX - frameW / 2) / (frameW / 2)

        if offset < -0.3:
            bearing = "nw"
        elif offset > 0.3:
            bearing = "ne"
        else:
            bearing = "n"

        self.motorController.setBearing(bearing, self.slowApproach)
        print(f"AprilTag {tagId}: bearing={bearing} offset={offset:.2f} area={areaRatio:.3f}")
