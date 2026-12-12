// Voice Agent - Watney only (移動・雑談・カメラ・天気すべて)
// G: 起動/停止, Space長押し: マイクON
(function () {
    var voiceAgentActive = false;
    var audioContext = null;
    var mediaStream = null;
    var audioProcessor = null;
    var micSourceNode = null;
    var micSilentGain = null;
    var micGraphLive = false;
    var audioBuffer = [];
    var micSending = false;
    var micInterval = null;
    var audioSent = false;
    var nextPlayTime = 0;
    var voiceOverlay = null;
    var chatLog = null;
    var apiKey = null;

    var SAMPLE_RATE = 24000;
    var INTENT_FALLBACK_MS = 1500;
    var MIN_TALK_MS = 300;

    var WATNEY_RE = /ワトニー|わとにー|watney/i;
    var GROK_RE = /グロック|ぐろっく|grok/i;

    var STOP_UTTERANCE_RE = /とまれ|止まって|止めて|ストップ|すとっぷ|停止|ていし|\bstop\b/i;
    var MOTION_UTTERANCE_RE = /前進|後進|ぜんしん|こうしん|みぎ|ひだり|右|左|ぐるぐる|回って|回転|まえに|前に|後ろ|うしろ|下が|パトロール/;
    var CAMERA_UTTERANCE_RE = /カメラ|見える|見て|みえる|みて/;
    var ROVER_STATUS_RE = /バッテリー|ばってりー|電池|残量|充電|wifi|ワイファイ|信号|cpu|シーピーユー/i;
    var LEADING_STOP_RE = /^(?:ストップ|すとっぷ|停止する|とまれ|止まって|止めて|stop)[。．\.!！、,\s]+|^停止[。．\.!！、,\s]+/i;
    var INTRO_RE = /自己紹介|じこしょうかい|紹介して|名乗って|なまえは|お名前|お前は誰|きみはだれ|あなたはだれ|だれ？|誰？|だれだ|誰だ|自己紹介して/i;
    var WATNEY_INTRO = "こんにちは！家庭探査ローバーのワトニーだよ。移動したり、カメラで周りを見たり、いろんなお手伝いができるんだ。よろしくね！";
    var SPECIALTY_RE = /得意技|とくいわざ|特技|とくぎ|得意なこと|とくいなこと|得意な技/i;
    var WATNEY_SPECIALTY = "ぐるぐるだよ！";

    var activeAgentId = "watney";
    var listeningAgentId = null;
    var talkArmed = false;
    var audioGen = 0;
    var micStartTime = 0;
    var awaitingTranscript = false;
    var transcriptWaitTimer = null;
    var agents = {};

    // --- UI ---
    function ensureOverlay() {
        if (voiceOverlay) return;
        voiceOverlay = document.createElement("div");
        voiceOverlay.id = "voiceAgentOverlay";
        voiceOverlay.style.cssText = "position:fixed;bottom:60px;left:50%;transform:translateX(-50%);z-index:9999;padding:10px 20px;border-radius:8px;background:rgba(0,0,0,0.8);color:white;font-size:16px;font-family:sans-serif;text-align:center;pointer-events:none;display:none;";
        document.body.appendChild(voiceOverlay);
    }

    function ensureChatLog() {
        if (chatLog) return;
        chatLog = document.createElement("div");
        chatLog.id = "voiceAgentChat";
        chatLog.style.cssText = "position:fixed;bottom:60px;right:10px;z-index:9999;width:320px;max-height:400px;overflow-y:auto;background:rgba(0,0,0,0.85);border-radius:8px;padding:10px;font-family:sans-serif;font-size:14px;color:white;display:none;";
        document.body.appendChild(chatLog);
    }

    function addChatMessage(who, text) {
        ensureChatLog();
        chatLog.style.display = "block";
        var msg = document.createElement("div");
        msg.style.cssText = "margin-bottom:6px;padding:4px 8px;border-radius:4px;word-wrap:break-word;";
        if (who === "user") {
            msg.style.background = "rgba(100,100,255,0.3)";
            msg.innerHTML = "<b style='color:#8af'>しゅんちゃん:</b> " + text;
        } else {
            msg.style.background = "rgba(0,180,0,0.2)";
            msg.innerHTML = "<b style='color:#0f0'>ワトニー:</b> " + text;
        }
        chatLog.appendChild(msg);
        chatLog.scrollTop = chatLog.scrollHeight;
        while (chatLog.children.length > 30) {
            chatLog.removeChild(chatLog.firstChild);
        }
    }

    function showStatus(text, color) {
        ensureOverlay();
        voiceOverlay.textContent = text;
        voiceOverlay.style.color = color || "white";
        voiceOverlay.style.display = "block";
    }

    function hideStatus() {
        if (voiceOverlay) voiceOverlay.style.display = "none";
    }

    function showStatusTemp(text, color, ms) {
        showStatus(text, color);
        setTimeout(hideStatus, ms || 2000);
    }

    function updateButton() {
        var btn = document.getElementById("voiceCommandButton");
        if (!btn) return;
        var icon = btn.querySelector("i");
        if (voiceAgentActive) {
            icon.textContent = "hearing";
            btn.style.color = "#0f0";
        } else {
            icon.textContent = "hearing_disabled";
            btn.style.color = "";
        }
    }

    function activeLabel() {
        return "ワトニー";
    }

    // --- Audio ---
    function float32ToBase64PCM16(float32Array) {
        var pcm16 = new Int16Array(float32Array.length);
        for (var i = 0; i < float32Array.length; i++) {
            var s = Math.max(-1, Math.min(1, float32Array[i]));
            pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }
        var bytes = new Uint8Array(pcm16.buffer);
        var binary = "";
        for (var j = 0; j < bytes.length; j++) {
            binary += String.fromCharCode(bytes[j]);
        }
        return btoa(binary);
    }

    function base64PCM16ToFloat32(base64String) {
        var binaryString = atob(base64String);
        var bytes = new Uint8Array(binaryString.length);
        for (var i = 0; i < binaryString.length; i++) {
            bytes[i] = binaryString.charCodeAt(i);
        }
        var pcm16 = new Int16Array(bytes.buffer);
        var float32 = new Float32Array(pcm16.length);
        for (var j = 0; j < pcm16.length; j++) {
            float32[j] = pcm16[j] / 32768.0;
        }
        return float32;
    }

    var playingSources = [];

    function playAudioDelta(base64Audio) {
        if (!audioContext) return;
        var float32Data = base64PCM16ToFloat32(base64Audio);
        var buffer = audioContext.createBuffer(1, float32Data.length, SAMPLE_RATE);
        buffer.getChannelData(0).set(float32Data);
        var source = audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContext.destination);
        var currentTime = audioContext.currentTime;
        var startTime = Math.max(currentTime, nextPlayTime);
        source.start(startTime);
        nextPlayTime = startTime + buffer.duration;
        playingSources.push(source);
        source.onended = function () {
            var idx = playingSources.indexOf(source);
            if (idx !== -1) playingSources.splice(idx, 1);
        };
    }

    function stopPlayback() {
        for (var i = 0; i < playingSources.length; i++) {
            try { playingSources[i].stop(); } catch (e) {}
        }
        playingSources = [];
        nextPlayTime = 0;
    }

    function transcriptHasStop(t) {
        return STOP_UTTERANCE_RE.test(String(t || ""));
    }

    function transcriptIsStopOnly(t) {
        var s = String(t || "").trim();
        if (!transcriptHasStop(s)) return false;
        return !MOTION_UTTERANCE_RE.test(s);
    }

    function isMotionRequest(t) {
        return MOTION_UTTERANCE_RE.test(String(t || "")) || transcriptHasStop(t);
    }

    function isCameraRequest(t) {
        return CAMERA_UTTERANCE_RE.test(String(t || ""));
    }

    function isRoverStatusRequest(t) {
        return ROVER_STATUS_RE.test(String(t || ""));
    }

    function isIntroRequest(t) {
        return INTRO_RE.test(String(t || ""));
    }

    function isSpecialtyRequest(t) {
        return SPECIALTY_RE.test(String(t || ""));
    }

    function readRoverStatus() {
        var data = window.lastWatneyHeartbeat;
        if (data) {
            return {
                battery_percent: data.BatteryPercent,
                battery_charging: !!data.BatteryCharging,
                wifi_ssid: data.SSID,
                wifi_quality: data.Quality,
                wifi_signal: data.Signal,
                cpu_percent: data.CPU,
                available: data.BatteryPercent != null && Number(data.BatteryPercent) >= 0
            };
        }
        var pctText = ($("#batteryPercent").text() || "").trim();
        var pct = parseInt(pctText, 10);
        return {
            battery_percent: isNaN(pct) ? null : pct,
            battery_charging: $("#batteryCharging").is(":visible"),
            available: !isNaN(pct) && pct >= 0
        };
    }

    // 短い定型フィードバックを LLM に一声だけ言わせる（tool 禁止）
    function sayBriefPhrase(agent, phrase, useListeningAudio) {
        var extra =
            "次の一句だけ声に出せ「" + phrase + "」。" +
            "繰り返すな。説明すな。ツールは呼ぶな。この一句以外は禁止。";
        if (useListeningAudio && listeningAgentId === agent.id && agent.ws) {
            agent.createResponse(extra, { toolChoice: "none" });
            return;
        }
        ensureAgentConnected(agent, function () {
            agent.deliverText("（短い返事をして）", extra, { toolChoice: "none" });
        });
    }

    function stripLeadingStopPhrases(t) {
        var s = String(t || "").trim();
        var prev;
        do {
            prev = s;
            s = s.replace(LEADING_STOP_RE, "").trim();
        } while (s !== prev && s.length > 0);
        return s;
    }

    function sendMotorStop() {
        $.ajax({
            url: "/voiceAgentAction",
            type: "POST",
            data: JSON.stringify({ action: "move", args: { direction: "stop" } }),
            contentType: "application/json",
            dataType: "json"
        });
    }

    function resolveTargetAgent(transcript) {
        // グロックは廃止。すべてワトニーが担当
        return "watney";
    }

    // 「ワトニー」「グロック」など名前だけの呼出 → 短い返事のみ
    function isNameOnlySwitch(transcript) {
        var t = String(transcript || "").trim();
        if (!t) return false;
        var compact = t.replace(/[。．\.!！?？、,\s　]/g, "");
        if (!compact) return false;
        var hasW = WATNEY_RE.test(compact);
        var hasG = GROK_RE.test(compact);
        if (!hasW && !hasG) return false;
        var stripped = compact
            .replace(WATNEY_RE, "")
            .replace(GROK_RE, "");
        return stripped.length === 0;
    }

    // --- Shared mic ---
    // ScriptProcessor を常時つなぐとメインスレッドが忙しくなり、
    // WebRTC映像の canvas キャプチャ（AprilTag）が黒/空になるので、
    // Space で話している間だけグラフを接続する。
    function ensureMicNodes() {
        if (!audioContext || !mediaStream) return false;
        if (!micSourceNode) {
            micSourceNode = audioContext.createMediaStreamSource(mediaStream);
        }
        if (!audioProcessor) {
            audioProcessor = audioContext.createScriptProcessor(4096, 1, 1);
            audioProcessor.onaudioprocess = function (e) {
                if (!micSending) return;
                audioBuffer.push(new Float32Array(e.inputBuffer.getChannelData(0)));
            };
        }
        if (!micSilentGain) {
            micSilentGain = audioContext.createGain();
            micSilentGain.gain.value = 0;
        }
        return true;
    }

    function connectMicCapture() {
        if (micGraphLive) return;
        if (!ensureMicNodes()) return;
        try {
            micSourceNode.connect(audioProcessor);
            audioProcessor.connect(micSilentGain);
            micSilentGain.connect(audioContext.destination);
            micGraphLive = true;
        } catch (e) {
            console.log("connectMicCapture failed", e);
        }
    }

    function disconnectMicCapture() {
        if (!micGraphLive) return;
        try { micSourceNode.disconnect(); } catch (e) {}
        try { audioProcessor.disconnect(); } catch (e) {}
        try { micSilentGain.disconnect(); } catch (e) {}
        micGraphLive = false;
    }

    function currentListenWs() {
        var a = agents[listeningAgentId || activeAgentId];
        return a && a.ws;
    }

    function startMicStream() {
        if (micInterval) return;
        micInterval = setInterval(function () {
            var ws = currentListenWs();
            if (audioBuffer.length === 0 || !ws || !micSending) {
                if (!micSending) audioBuffer = [];
                return;
            }
            var gen = audioGen;
            var totalLength = 0;
            for (var i = 0; i < audioBuffer.length; i++) totalLength += audioBuffer[i].length;
            var combined = new Float32Array(totalLength);
            var offset = 0;
            for (var j = 0; j < audioBuffer.length; j++) {
                combined.set(audioBuffer[j], offset);
                offset += audioBuffer[j].length;
            }
            audioBuffer = [];
            if (!micSending || gen !== audioGen || !ws) return;
            ws.send(JSON.stringify({
                type: "input_audio_buffer.append",
                audio: float32ToBase64PCM16(combined)
            }));
            if (gen === audioGen && micSending) audioSent = true;
        }, 100);
    }

    function stopMicStream() {
        if (micInterval) { clearInterval(micInterval); micInterval = null; }
    }

    function flushLocalAudioToServer(ws) {
        if (!ws || audioBuffer.length === 0) {
            audioBuffer = [];
            return false;
        }
        var totalLength = 0;
        for (var i = 0; i < audioBuffer.length; i++) totalLength += audioBuffer[i].length;
        var combined = new Float32Array(totalLength);
        var offset = 0;
        for (var j = 0; j < audioBuffer.length; j++) {
            combined.set(audioBuffer[j], offset);
            offset += audioBuffer[j].length;
        }
        audioBuffer = [];
        ws.send(JSON.stringify({
            type: "input_audio_buffer.append",
            audio: float32ToBase64PCM16(combined)
        }));
        audioSent = true;
        return true;
    }

    function clearTranscriptWait() {
        awaitingTranscript = false;
        if (transcriptWaitTimer) {
            clearTimeout(transcriptWaitTimer);
            transcriptWaitTimer = null;
        }
    }

    // --- Agent ---
    function createAgent(config) {
        var agent = {
            id: config.id,
            label: config.label,
            chatWho: config.chatWho,
            instructions: config.instructions,
            tools: config.tools,
            keyterms: config.keyterms,
            voice: config.voice || "rex",
            resetEachTurn: !!config.resetEachTurn,
            ws: null,
            connGen: 0,
            pendingMute: false,
            muteResponseId: null,
            conversationItemIds: [],
            replyText: "",
            chatLoggedResponseId: null
        };

        agent.sendSessionUpdate = function () {
            if (!agent.ws) return;
            agent.ws.send(JSON.stringify({
                type: "session.update",
                session: {
                    voice: agent.voice,
                    instructions: agent.instructions,
                    turn_detection: null,
                    audio: {
                        input: {
                            format: { type: "audio/pcm", rate: SAMPLE_RATE },
                            transcription: {
                                language_hint: "ja",
                                keyterms: agent.keyterms
                            }
                        },
                        output: { format: { type: "audio/pcm", rate: SAMPLE_RATE } }
                    },
                    tools: agent.tools
                }
            }));
        };

        agent.cancelResponse = function () {
            if (!agent.ws) return;
            try { agent.ws.send(JSON.stringify({ type: "response.cancel" })); } catch (e) {}
        };

        agent.clearInputBuffer = function () {
            if (!agent.ws) return;
            try { agent.ws.send(JSON.stringify({ type: "input_audio_buffer.clear" })); } catch (e) {}
        };

        agent.deleteConversation = function () {
            if (!agent.ws) {
                agent.conversationItemIds = [];
                return;
            }
            for (var i = 0; i < agent.conversationItemIds.length; i++) {
                agent.ws.send(JSON.stringify({
                    type: "conversation.item.delete",
                    item_id: agent.conversationItemIds[i]
                }));
            }
            agent.conversationItemIds = [];
        };

        agent.createResponse = function (extraInstructions, options) {
            if (!agent.ws) return;
            var response = {};
            if (extraInstructions) {
                if (options && options.replaceInstructions) {
                    response.instructions = extraInstructions;
                } else {
                    response.instructions = agent.instructions + extraInstructions;
                }
            }
            if (options && options.toolChoice) {
                response.tool_choice = options.toolChoice;
            }
            agent.ws.send(JSON.stringify({
                type: "response.create",
                response: response
            }));
        };

        agent.deliverText = function (text, extraInstructions, options) {
            if (!agent.ws) return;
            agent.ws.send(JSON.stringify({
                type: "conversation.item.create",
                item: {
                    type: "message",
                    role: "user",
                    content: [{ type: "input_text", text: text }]
                }
            }));
            agent.createResponse(extraInstructions, options);
        };

        agent.connect = function (onReady) {
            var gen = ++agent.connGen;
            agent.pendingMute = false;
            agent.muteResponseId = null;
            agent.conversationItemIds = [];
            agent.replyText = "";

            var old = agent.ws;
            agent.ws = null;
            if (old) {
                try {
                    old.onclose = null;
                    old.onmessage = null;
                    old.onerror = null;
                    old.close();
                } catch (e) {}
            }

            if (!apiKey || !voiceAgentActive) return;

            var socket = new WebSocket("wss://api.x.ai/v1/realtime?model=grok-voice-latest",
                ["xai-client-secret." + apiKey]);
            agent.ws = socket;

            socket.onopen = function () {
                if (gen !== agent.connGen || agent.ws !== socket) return;
                agent.sendSessionUpdate();
                if (onReady) onReady();
            };

            socket.onmessage = function (event) {
                if (gen !== agent.connGen || agent.ws !== socket) return;
                handleAgentEvent(agent, JSON.parse(event.data));
            };

            socket.onclose = function () {
                if (agent.ws === socket) agent.ws = null;
                if (voiceAgentActive && gen === agent.connGen) {
                    setTimeout(function () {
                        if (voiceAgentActive && gen === agent.connGen && !agent.ws) {
                            agent.connect();
                        }
                    }, 2000);
                }
            };

            socket.onerror = function () {
                if (gen === agent.connGen) {
                    console.error(agent.label + " connection error");
                }
            };
        };

        agent.disconnect = function () {
            agent.connGen += 1;
            if (agent.ws) {
                try {
                    agent.ws.onclose = null;
                    agent.ws.close();
                } catch (e) {}
                agent.ws = null;
            }
        };

        return agent;
    }

    function initAgents() {
        agents.watney = createAgent({
            id: "watney",
            label: "ワトニー",
            chatWho: "watney",
            voice: "rex",
            resetEachTurn: false,
            keyterms: [
                "前進", "後進", "とまれ", "みぎ", "ひだり", "ななめ", "斜め",
                "ぐるぐる", "パトロール", "ワトニー",
                "バッテリー", "残量", "充電",
                "カメラ", "見て", "天気", "何時", "ニュース", "自己紹介", "得意技"
            ],
            instructions: [
                "あなたはワトニー。ローバーのお友だち。名乗らなくてよい。",
                "日本語で自然に、親しみやすい口調で話せ。英語に切り替えない。同じ文を繰り返すな。",
                "「ローバーの全部を一人で担当」など役割説明はしゃべるな。",
                "自己紹介を求められたら、次の一文だけ言え「こんにちは！家庭探査ローバーのワトニーだよ。移動したり、カメラで周りを見たり、いろんなお手伝いができるんだ。よろしくね！」。前後に言葉を足すな。",
                "得意技・特技を聞かれたら、次の一文だけ言え「ぐるぐるだよ！」。前後に言葉を足すな。回らなくてよい。",
                "移動の復唱は短く（例: 前進します／はい）。",
                "移動・曲がる・停止・ぐるぐる・パトロール は対応ツールを呼べ。",
                "",
                "バッテリー・充電・WiFi・CPUなど機体の状態は get_rover_status を使え。残量はパーセントで簡潔に伝えよ。",
                "見えるもの確認は look ツールを使え。結果は見えているものへの短い提案として必ず声に出せ。動いているときは撮らない。止まったら提案してよい。",
                "今の時刻・日付は必ず get_current_time を使え。web_search で時刻を調べたり推測するな。",
                "天気は必ず get_weather を使え。web_search で天気を調べたり推測するな。",
                "ニュースや一般の事実確認は web_search を使え。",
                "カメラの内容と天気・検索を組み合わせて答えてよい。",
                "left/right は短く曲がる。ななめ・斜め前は forward_left / forward_right。ななめ後ろは backward_left / backward_right。spin はぐるぐるなど連続回転のみ。"
            ].join(""),
            tools: [
                {
                    type: "function",
                    name: "move",
                    description: "ローバーを動かす。left/right は約1秒。forward/backward/forward_left/forward_right/backward_left/backward_right は止まれまで。斜めは forward_left 等。stop で停止。",
                    parameters: {
                        type: "object",
                        properties: {
                            direction: { type: "string", enum: ["forward", "backward", "forward_left", "forward_right", "backward_left", "backward_right", "left", "right", "stop"] }
                        },
                        required: ["direction"]
                    }
                },
                {
                    type: "function",
                    name: "spin",
                    description: "ぐるぐるなど連続回転（止まれまで）",
                    parameters: { type: "object", properties: {} }
                },
                {
                    type: "function",
                    name: "patrol",
                    description: "パトロール開始/停止",
                    parameters: {
                        type: "object",
                        properties: {
                            action: { type: "string", enum: ["start", "stop"] }
                        },
                        required: ["action"]
                    }
                },
                {
                    type: "function",
                    name: "get_rover_status",
                    description: "バッテリー残量・充電・WiFi・CPUなどローバー本体の状態を返す。",
                    parameters: { type: "object", properties: {} }
                },
                {
                    type: "web_search",
                    location: { country: "JP", city: "Tokyo" }
                },
                {
                    type: "function",
                    name: "get_current_time",
                    description: "今の正確な日付と時刻（日本時間）を返す。何時・何日か聞かれたら必ず使う。",
                    parameters: { type: "object", properties: {} }
                },
                {
                    type: "function",
                    name: "get_weather",
                    description: "今の天気を返す。天気・気温を聞かれたら必ず使う。省略時は東京。",
                    parameters: {
                        type: "object",
                        properties: {
                            place: {
                                type: "string",
                                description: "地名（例: 東京, 大阪, 札幌）。省略時は東京"
                            }
                        }
                    }
                },
                {
                    type: "function",
                    name: "look",
                    description: "カメラで見えるものを確認し、短い提案をする。動いているときは使えない。止まってから使う。必要なら結果を天気や検索と組み合わせて答える。",
                    parameters: {
                        type: "object",
                        properties: {
                            question: { type: "string" }
                        }
                    }
                }
            ]
        });
        agents.grok = null;
    }

    function prepareListeningAgent(onReady) {
        listeningAgentId = activeAgentId;
        var agent = agents[listeningAgentId];
        if (!agent) return;

        agent.cancelResponse();
        stopPlayback();

        if (agent.resetEachTurn || !agent.ws) {
            audioGen += 1;
            agent.connect(function () {
                startMicStream();
                if (onReady) onReady();
            });
        } else {
            agent.clearInputBuffer();
            startMicStream();
            if (onReady) onReady();
        }
    }

    function startTalking() {
        if (!voiceAgentActive) return;
        stopPlayback();
        clearTranscriptWait();
        talkArmed = true;
        audioGen += 1;
        micSending = true;
        micStartTime = Date.now();
        audioBuffer = [];
        audioSent = false;
        connectMicCapture();
        showStatus("🎤 " + activeLabel(), "#f44");
        prepareListeningAgent(function () {
            if (!talkArmed || !voiceAgentActive) return;
            micSending = true;
            connectMicCapture();
        });
    }

    function stopTalking() {
        talkArmed = false;
        if (!micSending) {
            disconnectMicCapture();
            hideStatus();
            return;
        }
        micSending = false;
        hideStatus();

        var agent = agents[listeningAgentId];
        var ws = agent && agent.ws;
        flushLocalAudioToServer(ws);
        disconnectMicCapture();
        audioGen += 1;
        audioBuffer = [];

        var held = Date.now() - micStartTime;
        if (ws && audioSent && held >= MIN_TALK_MS) {
            ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
            awaitingTranscript = true;
            if (transcriptWaitTimer) clearTimeout(transcriptWaitTimer);
            transcriptWaitTimer = setTimeout(function () {
                if (!awaitingTranscript) return;
                awaitingTranscript = false;
                transcriptWaitTimer = null;
                // transcript なし → 聞いたエージェントで続行
                if (agent) agent.createResponse();
            }, INTENT_FALLBACK_MS);
        } else if (ws) {
            agent.clearInputBuffer();
            audioSent = false;
        }
    }

    function handleTranscript(listener, raw) {
        addChatMessage("user", raw);

        var targetId = resolveTargetAgent(raw);
        activeAgentId = targetId;
        var target = agents[targetId];

        // 名前だけ → 切替＋短い返事
        if (isNameOnlySwitch(raw)) {
            listener.cancelResponse();
            listener.clearInputBuffer();
            if (listener.resetEachTurn) listener.deleteConversation();
            showStatusTemp("→ " + target.label, "#0f0", 1200);
            var useAudio = listener.id === target.id;
            if (!useAudio) {
                // 聞き役と違う相手に切り替えたのでテキストで一言
                sayBriefPhrase(target, "はい", false);
            } else {
                sayBriefPhrase(target, "はい", true);
            }
            return;
        }

        var cleaned = stripLeadingStopPhrases(raw);

        // 別エージェントへ振る場合: 聞き役をキャンセルし、テキストで渡す
        if (targetId !== listener.id) {
            listener.cancelResponse();
            listener.clearInputBuffer();
            if (listener.resetEachTurn) listener.deleteConversation();

            ensureAgentConnected(target, function () {
                dispatchToAgent(target, raw, cleaned, false);
            });
            return;
        }

        dispatchToAgent(listener, raw, cleaned, true);
    }

    function ensureAgentConnected(agent, thenFn) {
        if (agent.ws && agent.ws.readyState === WebSocket.OPEN) {
            thenFn();
            return;
        }
        agent.connect(thenFn);
    }

    function dispatchToAgent(agent, raw, cleaned, useListeningAudio) {
        // すべてワトニーが担当
        if (isIntroRequest(raw)) {
            if (typeof window.sayVoicePhrase === "function") {
                window.sayVoicePhrase(WATNEY_INTRO);
            } else {
                sayBriefPhrase(agent, WATNEY_INTRO, useListeningAudio);
            }
            return;
        }
        if (isSpecialtyRequest(raw)) {
            if (typeof window.sayVoicePhrase === "function") {
                window.sayVoicePhrase(WATNEY_SPECIALTY);
            } else {
                sayBriefPhrase(agent, WATNEY_SPECIALTY, useListeningAudio);
            }
            return;
        }
        if (transcriptIsStopOnly(raw)) {
            sendMotorStop();
            sayBriefPhrase(agent, "はい", useListeningAudio);
            return;
        }
        if (cleaned && cleaned !== raw && MOTION_UTTERANCE_RE.test(cleaned)) {
            sendMotorStop();
            if (useListeningAudio && listeningAgentId === "watney" && agent.ws) {
                agent.createResponse(
                    "停止は済み。今の指示は「" + cleaned + "」だけ。stopツールは呼ぶな。短く復唱して実行せよ。"
                );
            } else {
                agent.deliverText(cleaned, "短く復唱してツールで実行せよ。");
            }
            return;
        }
        if (transcriptHasStop(raw)) sendMotorStop();
        if (useListeningAudio && listeningAgentId === "watney") {
            agent.createResponse();
        } else {
            agent.deliverText(raw);
        }
    }

    function handleAgentEvent(agent, event) {
        if (event.type === "conversation.item.created" && event.item && event.item.id) {
            agent.conversationItemIds.push(event.item.id);
        }

        if (event.type === "response.created" && agent.pendingMute) {
            agent.muteResponseId = event.response.id;
            agent.pendingMute = false;
            return;
        }

        var isMuted = agent.muteResponseId && event.response_id === agent.muteResponseId;

        switch (event.type) {
            case "session.updated":
                console.log(agent.label + " session.updated");
                break;
            case "response.output_audio.delta":
                if (!isMuted) playAudioDelta(event.delta);
                break;
            case "response.audio_transcript.delta":
                if (!isMuted) agent.replyText += event.delta;
                break;
            case "response.audio_transcript.done":
                if (!isMuted && agent.replyText) {
                    addChatMessage(agent.chatWho, agent.replyText);
                    agent.chatLoggedResponseId = event.response_id;
                }
                agent.replyText = "";
                break;
            case "response.done":
                // audio_transcript.done と二重表示しない
                if (!isMuted && event.response && event.response.id !== agent.chatLoggedResponseId) {
                    if (event.response.output) {
                        for (var oi = 0; oi < event.response.output.length; oi++) {
                            var outputItem = event.response.output[oi];
                            if (!outputItem.content) continue;
                            for (var ci = 0; ci < outputItem.content.length; ci++) {
                                var c = outputItem.content[ci];
                                if (c.transcript) addChatMessage(agent.chatWho, c.transcript);
                                else if (c.text) addChatMessage(agent.chatWho, c.text);
                            }
                        }
                    }
                }
                agent.chatLoggedResponseId = null;
                if (isMuted) {
                    agent.muteResponseId = null;
                    if (agent.resetEachTurn) agent.deleteConversation();
                } else if (agent.clearPhraseOnly) {
                    agent.clearPhraseOnly = false;
                    agent.deleteConversation();
                }
                break;
            case "conversation.item.input_audio_transcription.completed":
                if (!event.transcript) break;
                if (agent.id !== listeningAgentId || !awaitingTranscript) {
                    console.log("Ignoring transcript on", agent.id, event.transcript);
                    break;
                }
                clearTranscriptWait();
                handleTranscript(agent, event.transcript);
                break;
            case "response.function_call_arguments.done":
                handleFunctionCall(agent, event);
                break;
            case "error":
                console.error(agent.label + " error:", event.error);
                break;
        }
    }

    function ackFunctionCall(agent, callId, outputObj) {
        if (!agent.ws) return;
        agent.ws.send(JSON.stringify({
            type: "conversation.item.create",
            item: {
                type: "function_call_output",
                call_id: callId,
                output: JSON.stringify(outputObj)
            }
        }));
        agent.ws.send(JSON.stringify({ type: "response.create" }));
    }

    var WEATHER_PLACES = {
        "東京": [35.6812, 139.7671],
        "とうきょう": [35.6812, 139.7671],
        "tokyo": [35.6812, 139.7671],
        "大阪": [34.6937, 135.5023],
        "おおさか": [34.6937, 135.5023],
        "名古屋": [35.1815, 136.9066],
        "札幌": [43.0618, 141.3545],
        "福岡": [33.5904, 130.4017],
        "横浜": [35.4437, 139.6380],
        "京都": [35.0116, 135.7681],
        "神戸": [34.6901, 135.1956],
        "仙台": [38.2682, 140.8694],
        "広島": [34.3853, 132.4553],
        "那覇": [26.2124, 127.6809]
    };

    function resolveWeatherPlace(place) {
        var key = String(place || "東京").trim().toLowerCase();
        var entries = Object.keys(WEATHER_PLACES);
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].toLowerCase() === key || key.indexOf(entries[i]) !== -1) {
                return { name: entries[i], lat: WEATHER_PLACES[entries[i]][0], lon: WEATHER_PLACES[entries[i]][1] };
            }
        }
        return { name: "東京", lat: 35.6812, lon: 139.7671 };
    }

    function weatherCodeJa(code) {
        var c = Number(code);
        if (c === 0) return "晴れ";
        if (c === 1) return "ほぼ晴れ";
        if (c === 2) return "一部くもり";
        if (c === 3) return "くもり";
        if (c === 45 || c === 48) return "霧";
        if (c >= 51 && c <= 57) return "霧雨";
        if (c >= 61 && c <= 67) return "雨";
        if (c >= 71 && c <= 77) return "雪";
        if (c >= 80 && c <= 82) return "にわか雨";
        if (c >= 85 && c <= 86) return "にわか雪";
        if (c >= 95) return "雷雨";
        return "不明";
    }

    function fetchWeather(place, done) {
        var loc = resolveWeatherPlace(place);
        var url = "https://api.open-meteo.com/v1/forecast"
            + "?latitude=" + loc.lat
            + "&longitude=" + loc.lon
            + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation"
            + "&daily=temperature_2m_max,temperature_2m_min,weather_code"
            + "&timezone=Asia%2FTokyo"
            + "&forecast_days=1";
        fetch(url).then(function (res) {
            return res.json();
        }).then(function (data) {
            var cur = data.current || {};
            var daily = data.daily || {};
            done({
                place: loc.name,
                timezone: "Asia/Tokyo",
                temperature_c: cur.temperature_2m,
                feels_like_c: cur.apparent_temperature,
                humidity_percent: cur.relative_humidity_2m,
                wind_speed_kmh: cur.wind_speed_10m,
                precipitation_mm: cur.precipitation,
                condition: weatherCodeJa(cur.weather_code),
                weather_code: cur.weather_code,
                today_max_c: daily.temperature_2m_max && daily.temperature_2m_max[0],
                today_min_c: daily.temperature_2m_min && daily.temperature_2m_min[0],
                observed_at: cur.time
            });
        }).catch(function (err) {
            done({ error: String(err), place: loc.name });
        });
    }


    function looksChineseText(text) {
        if (!text) return false;
        if (/[吗吧呢您啥]|什么|怎么|看见|一起玩|要不要|这是|那个|好玩|可以/.test(text)) return true;
        var kana = (text.match(/[\u3040-\u30ff]/g) || []).length;
        var han = (text.match(/[\u4e00-\u9fff]/g) || []).length;
        return han >= 3 && kana === 0;
    }

    function captureLookSuggestion(question, done) {
        var video = document.getElementById("vid");
        if (!video || video.videoWidth <= 0) {
            done({ description: "カメラがない" });
            return;
        }
        if (isClientOrServerMoving()) {
            done({
                description: "うごいているから今はとれないよ。止まってから見てね",
                skipped: true
            });
            return;
        }
        try {
            var canvas = document.createElement("canvas");
            canvas.width = 640; canvas.height = 480;
            canvas.getContext("2d").drawImage(video, 0, 0, 640, 480);
            var base64 = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
            var q = question || "何が見える？提案して";

            // Pi 側 DNS が不安定なことがあるので、ブラウザから Vision を呼ぶ
            function viaBrowser() {
                if (!apiKey) return Promise.reject(new Error("no_api_key"));
                var prompt =
                    "You are Watney, a Japanese-speaking robot rover for a child in Japan. "
                    + "Reply ONLY in Japanese. Never use Chinese. Never use English. "
                    + "Name what you see in one short Japanese phrase, then one playful suggestion. "
                    + "Under 40 Japanese characters. Prefer hiragana. "
                    + "Examples: コップがあるよ。おちゃのむ？ / ぬいぐるみだ！いっしょにあそぼ？ "
                    + "User question: " + q;
                return fetch("https://api.x.ai/v1/chat/completions", {
                    method: "POST",
                    headers: {
                        "Authorization": "Bearer " + apiKey,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        model: "grok-4-fast",
                        messages: [
                            {
                                role: "system",
                                content: "出力は必ず日本語のみ。中国語・英語は禁止。ひらがな多めの話し言葉で。"
                            },
                            {
                                role: "user",
                                content: [
                                    { type: "image_url", image_url: { url: "data:image/jpeg;base64," + base64 } },
                                    { type: "text", text: prompt }
                                ]
                            }
                        ],
                        temperature: 0.4
                    })
                }).then(function (res) {
                    if (!res.ok) throw new Error("vision_http_" + res.status);
                    return res.json();
                }).then(function (result) {
                    var description = (((result || {}).choices || [])[0] || {}).message;
                    description = description && description.content ? String(description.content).trim() : "";
                    if (!description || looksChineseText(description)) {
                        description = "なにかみえるよ。いっしょにあそぼ？";
                    }
                    return { description: description };
                });
            }

            function viaServer() {
                return fetch("/voiceAgentLook", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ image: base64, question: q })
                }).then(function (res) {
                    if (!res.ok) throw new Error("look_http_" + res.status);
                    return res.json();
                }).then(function (data) {
                    return {
                        description: (data && data.description) || "いまうまく見えなかったよ",
                        skipped: !!(data && data.skipped)
                    };
                });
            }

            viaBrowser().catch(function (err) {
                console.warn("browser vision failed, fallback to server", err);
                return viaServer();
            }).then(function (payload) {
                done(payload);
            }).catch(function () {
                done({ description: "いまうまく見えなかったよ" });
            });
        } catch (e) {
            done({ description: "いまうまく見えなかったよ" });
        }
    }

    var autoLookTimer = null;
    var lastAutoLookAt = 0;
    var wasMotorsMoving = false;
    var autoLookInFlight = false;

    function isClientOrServerMoving() {
        if (up || down || left || right) return true;
        if (typeof lastBearing !== "undefined" && lastBearing && lastBearing !== "0" && lastBearing !== -1) return true;
        if (window.lastWatneyHeartbeat && window.lastWatneyHeartbeat.MotorsMoving) return true;
        return false;
    }

    function scheduleAutoLookSuggest() {
        if (!voiceAgentActive) return;
        if (autoLookTimer) clearTimeout(autoLookTimer);
        autoLookTimer = setTimeout(function () {
            autoLookTimer = null;
            if (!voiceAgentActive || autoLookInFlight) return;
            if (isClientOrServerMoving()) return;
            if (Date.now() - lastAutoLookAt < 12000) return;
            autoLookInFlight = true;
            captureLookSuggestion("何が見える？短い提案をして", function (payload) {
                autoLookInFlight = false;
                if (!voiceAgentActive || isClientOrServerMoving()) return;
                if (payload.skipped) return;
                lastAutoLookAt = Date.now();
                if (payload.description && typeof window.sayVoicePhrase === "function") {
                    window.sayVoicePhrase(payload.description);
                }
            });
        }, 1600);
    }

    function noteMotionForAutoLook(moving) {
        if (moving) {
            wasMotorsMoving = true;
            if (autoLookTimer) {
                clearTimeout(autoLookTimer);
                autoLookTimer = null;
            }
            return;
        }
        if (wasMotorsMoving) {
            wasMotorsMoving = false;
            scheduleAutoLookSuggest();
        }
    }

    function handleFunctionCall(agent, event) {
        var name = event.name;
        var args = {};
        try { args = JSON.parse(event.arguments); } catch (e) {}
        console.log(agent.label + " function:", name, args);

        if (!agent.ws) return;

        if (name === "get_rover_status") {
            ackFunctionCall(agent, event.call_id, readRoverStatus());
            return;
        }

        if (name === "get_current_time") {
            var now = new Date();
            var opts = {
                timeZone: "Asia/Tokyo",
                year: "numeric",
                month: "long",
                day: "numeric",
                weekday: "long",
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
                hour12: false
            };
            ackFunctionCall(agent, event.call_id, {
                timezone: "Asia/Tokyo",
                iso: now.toISOString(),
                local: now.toLocaleString("ja-JP", opts),
                hour24: Number(now.toLocaleString("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false })),
                minute: Number(now.toLocaleString("en-US", { timeZone: "Asia/Tokyo", minute: "numeric" }))
            });
            return;
        }

        if (name === "get_weather") {
            var weatherGen = agent.connGen;
            fetchWeather(args.place, function (payload) {
                if (!agent.ws || agent.connGen !== weatherGen) return;
                ackFunctionCall(agent, event.call_id, payload);
            });
            return;
        }

        if (name === "look") {
            var lookGen = agent.connGen;
            function finishLook(payload) {
                if (!agent.ws || agent.connGen !== lookGen) return;
                agent.ws.send(JSON.stringify({
                    type: "conversation.item.create",
                    item: {
                        type: "function_call_output",
                        call_id: event.call_id,
                        output: JSON.stringify(payload)
                    }
                }));
                // 無音の response.create は sayVoicePhrase と競合するので使わない
                var line = payload.description || "いまうまく見えなかったよ";
                if (typeof window.sayVoicePhrase === "function") {
                    window.sayVoicePhrase(line);
                }
            }
            captureLookSuggestion(args.question || "何が見える？提案して", function (payload) {
                finishLook(payload);
            });
            return;
        }

        // move / spin / patrol
        $.ajax({
            url: "/voiceAgentAction",
            type: "POST",
            data: JSON.stringify({ action: name, args: args }),
            contentType: "application/json",
            dataType: "json"
        });
        agent.ws.send(JSON.stringify({
            type: "conversation.item.create",
            item: {
                type: "function_call_output",
                call_id: event.call_id,
                output: JSON.stringify({ status: "ok" })
            }
        }));
        agent.pendingMute = true;
        agent.ws.send(JSON.stringify({
            type: "response.create",
            response: { tools: [] }
        }));
    }

    // --- Start/Stop ---
    async function startVoiceAgent() {
        try {
            if (!window.isSecureContext) {
                showStatusTemp("HTTPSで開いてください（マイクは安全な接続が必要）", "#f44", 4000);
                return;
            }
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                showStatusTemp("このブラウザはマイクに対応していません", "#f44", 4000);
                return;
            }

            var resp = await fetch("/getApiKey");
            if (!resp.ok) throw new Error("api_key_http_" + resp.status);
            var data = await resp.json();
            apiKey = data.key;
            if (!apiKey) throw new Error("api_key_missing");

            mediaStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });
            audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });
            if (audioContext.state === "suspended") {
                try { await audioContext.resume(); } catch (e) {}
            }
            micSourceNode = null;
            audioProcessor = null;
            micSilentGain = null;
            micGraphLive = false;
            // マイクグラフはまだ接続しない（AprilTag用の映像キャプチャを守る）
            ensureMicNodes();

            // getUserMedia 後に映像が止まることがあるので再生を促す
            var vid = document.getElementById("vid");
            if (vid && vid.paused) {
                try { vid.play(); } catch (e) {}
            }
            if (typeof window.ensureAprilTagFrames === "function") {
                window.ensureAprilTagFrames();
            }

            initAgents();
            activeAgentId = "watney";
            voiceAgentActive = true;
            if (!window._watneyAutoLookPoll) {
                window._watneyAutoLookPoll = setInterval(function () {
                    if (!voiceAgentActive) return;
                    noteMotionForAutoLook(isClientOrServerMoving());
                }, 400);
            }
            updateButton();

            agents.watney.connect(function () {
                startMicStream();
                if (typeof window.ensureAprilTagFrames === "function") {
                    window.ensureAprilTagFrames();
                }
                showStatusTemp("準備OK ワトニー (Space)", "#0f0", 3000);
            });
        } catch (err) {
            console.error("startVoiceAgent failed", err);
            var name = (err && err.name) || "";
            var msg = (err && err.message) || String(err || "");
            if (name === "NotAllowedError" || name === "PermissionDeniedError") {
                showStatusTemp("マイクが拒否されています。アドレス欄の🔒から許可してね", "#f44", 5000);
            } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
                showStatusTemp("マイクが見つかりません。PCにマイクがあるか確認してね", "#f44", 5000);
            } else if (name === "NotReadableError" || name === "TrackStartError") {
                showStatusTemp("マイクがほかのアプリで使われています", "#f44", 5000);
            } else if (msg.indexOf("api_key") !== -1) {
                showStatusTemp("APIキーを取得できませんでした", "#f44", 4000);
            } else {
                showStatusTemp("ボイス起動に失敗: " + (name || msg || "不明"), "#f44", 5000);
            }
        }
    }

    function stopVoiceAgent() {
        voiceAgentActive = false;
        if (window._watneyAutoLookPoll) {
            clearInterval(window._watneyAutoLookPoll);
            window._watneyAutoLookPoll = null;
        }
        if (autoLookTimer) { clearTimeout(autoLookTimer); autoLookTimer = null; }
        wasMotorsMoving = false;
        talkArmed = false;
        micSending = false;
        clearTranscriptWait();
        stopMicStream();
        disconnectMicCapture();
        if (agents.watney) agents.watney.disconnect();
        agents.grok = null;
        if (mediaStream) { mediaStream.getTracks().forEach(function (t) { t.stop(); }); mediaStream = null; }
        if (audioContext) { audioContext.close(); audioContext = null; }
        micSourceNode = null;
        audioProcessor = null;
        micSilentGain = null;
        micGraphLive = false;
        nextPlayTime = 0;
        updateButton();
        hideStatus();
        if (chatLog) chatLog.style.display = "none";
        if (typeof window.ensureAprilTagFrames === "function") {
            window.ensureAprilTagFrames();
        }
    }

    function toggleVoiceAgent() {
        if (voiceAgentActive) stopVoiceAgent();
        else startVoiceAgent();
    }

    document.addEventListener("keydown", function (e) {
        if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
        if (e.repeat) return;
        if (e.key === "g" || e.key === "G") {
            toggleVoiceAgent();
        } else if (e.key === " " && voiceAgentActive) {
            e.preventDefault();
            startTalking();
        }
    });

    document.addEventListener("keyup", function (e) {
        if (e.key === " " && voiceAgentActive) {
            e.preventDefault();
            stopTalking();
        }
    });

    window.toggleVoiceCommand = toggleVoiceAgent;

    // 指定文言だけ読み上げ（重複・御用ですか等を足させない）
    var lastVoicePhrase = "";
    var lastVoicePhraseAt = 0;
    window.sayVoicePhrase = function (phrase) {
        if (!phrase) return;
        if (!voiceAgentActive || !apiKey) {
            console.log("sayVoicePhrase: voice agent off — press G first:", phrase);
            return;
        }
        var now = Date.now();
        if (phrase === lastVoicePhrase && (now - lastVoicePhraseAt) < 8000) {
            console.log("sayVoicePhrase: skip duplicate", phrase);
            return;
        }
        lastVoicePhrase = phrase;
        lastVoicePhraseAt = now;
        if (!agents.watney) initAgents();
        var agent = agents.watney;
        var instructions =
            "読み上げ専用。日本語のみ。中国語禁止。英語禁止。次の【文言】を日本語のままちょうど1回だけ声に出せ。翻訳するな。2回言ってはいけない。繰り返すな。" +
            "前後に言葉を足すな。了解・御用・はい・何かあったら・教えてね等は絶対禁止。" +
            "説明禁止。ツール禁止。沈黙も禁止。出力は【文言】1回のみ。\n【文言】" + phrase;
        ensureAgentConnected(agent, function () {
            try { agent.cancelResponse(); } catch (e) {}
            try { agent.deleteConversation(); } catch (e) {}
            agent.clearPhraseOnly = true;
            agent.ws.send(JSON.stringify({
                type: "conversation.item.create",
                item: {
                    type: "message",
                    role: "user",
                    content: [{ type: "input_text", text: "【文言】を1回だけ読め。繰り返すな。" }]
                }
            }));
            agent.createResponse(instructions, {
                toolChoice: "none",
                replaceInstructions: true
            });
        });
    };
})();
