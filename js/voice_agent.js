// Voice Agent - Push-to-Talk + Function Calling
// G: 起動/停止, Space長押し: マイクON → Voice Agentにリアルタイム送信
(function () {
    var ws = null;
    var voiceAgentActive = false;
    var audioContext = null;
    var mediaStream = null;
    var audioProcessor = null;
    var audioBuffer = [];
    var micSending = false;
    var micInterval = null;
    var audioSent = false;
    var nextPlayTime = 0;
    var voiceOverlay = null;
    var chatLog = null;
    var apiKey = null;

    var SAMPLE_RATE = 24000;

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
        while (chatLog.children.length > 20) {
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

    // --- Audio utilities ---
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

    // --- Audio playback ---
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
            try { playingSources[i].stop(); } catch(e) {}
        }
        playingSources = [];
        nextPlayTime = 0;
    }

    var STOP_UTTERANCE_RE = /とまれ|止まって|止めて|ストップ|すとっぷ|停止|ていし|\bstop\b/i;
    var MOTION_UTTERANCE_RE = /前進|後進|ぜんしん|こうしん|みぎ|ひだり|右|左|ぐるぐる|回って|回転|まえに|前に|後ろ|うしろ|下が/;
    // 区切り付きの先頭停止語だけ除去（「停止してください」の「停止」は消さない）
    var LEADING_STOP_RE = /^(?:ストップ|すとっぷ|停止する|とまれ|止まって|止めて|stop)[。．\.!！、,\s]+|^停止[。．\.!！、,\s]+/i;

    function transcriptHasStop(t) {
        return STOP_UTTERANCE_RE.test(String(t || ""));
    }

    function transcriptIsStopOnly(t) {
        var s = String(t || "").trim();
        if (!transcriptHasStop(s)) return false;
        return !MOTION_UTTERANCE_RE.test(s);
    }

    // 前PTTの停止語が「ストップ、右に」のように先頭へ残ったときだけ除去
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

    // --- Mic streaming to Voice Agent ---
    var audioGen = 0;
    var connGen = 0;
    var talkArmed = false;
    var recordSkipUntil = 0;
    var awaitingTranscript = false;
    var transcriptWaitTimer = null;
    var INTENT_FALLBACK_MS = 1500;

    function clearTranscriptWait() {
        awaitingTranscript = false;
        if (transcriptWaitTimer) {
            clearTimeout(transcriptWaitTimer);
            transcriptWaitTimer = null;
        }
    }

    function createIntentResponse(extraInstructions) {
        if (!ws) return;
        var response = {};
        if (extraInstructions) {
            response.instructions = SESSION_INSTRUCTIONS + extraInstructions;
        }
        ws.send(JSON.stringify({
            type: "response.create",
            response: response
        }));
    }

    function startMicStream() {
        if (micInterval) return;
        micInterval = setInterval(function () {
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

    var micStartTime = 0;
    var MIN_TALK_MS = 300;

    var SESSION_INSTRUCTIONS = [
        "あなたはワトニー。ロボット。一人称は「ワトニー」だが名乗らなくていい。",
        "必ず日本語で短く返事（5文字以内）。ユーザーは日本語で話す。英語には切り替えない。",
        "毎回の指示を独立して処理しろ。前の指示に引きずられるな。",
        "『とまれ』『停止』『ストップ』など停止の指示が来たら必ずすぐ move(stop) を呼べ。前の動作を復唱するな。",
        "音声認識は崩れることがある。文字どおりではなく、音と文脈から意図を推測せよ。",
        "移動・曲がる・停止・ぐるぐる・パトロール・カメラ確認は必ず対応するツールを呼べ。口だけで答えてスタックするな。",
        "left/right は短く曲がる指示。spin は「ぐるぐる」など明示的な連続回転のみ。"
    ].join("");

    var SESSION_TOOLS = [
        {
            type: "function",
            name: "move",
            description: "ローバーを動かす。left/right は約1秒の短回転。forward/backward は止まれまで継続。stop で停止。連続回転には spin。",
            parameters: {
                type: "object",
                properties: {
                    direction: { type: "string", enum: ["forward", "backward", "left", "right", "stop"] }
                },
                required: ["direction"]
            }
        },
        {
            type: "function",
            name: "spin",
            description: "ぐるぐるなど明示的な連続回転（止まれまで続く）",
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
            name: "look",
            description: "カメラで見えるものを確認",
            parameters: {
                type: "object",
                properties: {
                    question: { type: "string" }
                }
            }
        }
    ];

    function sendSessionUpdate() {
        if (!ws) return;
        ws.send(JSON.stringify({
            type: "session.update",
            session: {
                voice: "rex",
                instructions: SESSION_INSTRUCTIONS,
                turn_detection: null,
                audio: {
                    input: {
                        format: { type: "audio/pcm", rate: SAMPLE_RATE },
                        transcription: {
                            language_hint: "ja",
                            keyterms: [
                                "前進", "後進", "とまれ", "みぎ", "ひだり",
                                "ぐるぐる", "パトロール", "ワトニー"
                            ]
                        }
                    },
                    output: { format: { type: "audio/pcm", rate: SAMPLE_RATE } }
                },
                tools: SESSION_TOOLS
            }
        }));
    }

    // clear/delete では残るため、PTTごとに Realtime 接続を新規作成する
    function hardResetRealtime(onReady) {
        var gen = ++connGen;
        audioGen += 1;
        pendingMute = false;
        muteResponseId = null;
        conversationItemIds = [];
        watneyText = "";

        var old = ws;
        ws = null;
        stopMicStream();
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
        ws = socket;

        socket.onopen = function () {
            if (gen !== connGen || ws !== socket) return;
            sendSessionUpdate();
            startMicStream();
            if (onReady) onReady();
        };

        socket.onmessage = function (event) {
            if (gen !== connGen || ws !== socket) return;
            handleEvent(JSON.parse(event.data));
        };

        socket.onclose = function () {
            if (ws === socket) ws = null;
            stopMicStream();
            if (voiceAgentActive && gen === connGen) {
                setTimeout(function () {
                    if (voiceAgentActive && gen === connGen && !ws) {
                        hardResetRealtime();
                    }
                }, 2000);
            }
        };

        socket.onerror = function () {
            if (gen === connGen) showStatusTemp("接続エラー", "#f44", 3000);
        };
    }

    function startTalking() {
        if (!voiceAgentActive) return;
        stopPlayback();
        clearTranscriptWait();
        talkArmed = true;
        audioGen += 1;
        recordSkipUntil = 0;
        micSending = true;
        micStartTime = Date.now();
        audioBuffer = [];
        audioSent = false;
        showStatus("🎤 ...", "#f44");
        hardResetRealtime(function () {
            if (!talkArmed || !voiceAgentActive) return;
            // 接続待ち中に録った音声は消さない（「停止します」→「しします」の原因だった）
            micSending = true;
        });
    }

    function flushLocalAudioToServer() {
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

    function stopTalking() {
        talkArmed = false;
        if (!micSending) {
            hideStatus();
            return;
        }
        micSending = false;
        hideStatus();
        // 離す直前の未送信チャンクを捨てると語尾が欠けるので、先に flush してから commit
        flushLocalAudioToServer();
        audioGen += 1;
        audioBuffer = [];
        var held = Date.now() - micStartTime;
        if (ws && audioSent && held >= MIN_TALK_MS) {
            // 停止判定のため transcript を待ってから response.create
            ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
            awaitingTranscript = true;
            if (transcriptWaitTimer) clearTimeout(transcriptWaitTimer);
            transcriptWaitTimer = setTimeout(function () {
                if (!awaitingTranscript) return;
                awaitingTranscript = false;
                transcriptWaitTimer = null;
                createIntentResponse();
            }, INTENT_FALLBACK_MS);
        } else if (ws) {
            try { ws.send(JSON.stringify({ type: "input_audio_buffer.clear" })); } catch (e) {}
            audioSent = false;
        }
    }

    // --- WebSocket ---
    function connect() {
        hardResetRealtime(function () {
            showStatusTemp("準備OK (Space長押しで話す)", "#0f0", 3000);
        });
    }

    var watneyText = "";
    var pendingMute = false;
    var muteResponseId = null;
    var conversationItemIds = [];

    function deleteAllConversationItems() {
        if (!ws) {
            conversationItemIds = [];
            return;
        }
        for (var i = 0; i < conversationItemIds.length; i++) {
            ws.send(JSON.stringify({
                type: "conversation.item.delete",
                item_id: conversationItemIds[i]
            }));
        }
        conversationItemIds = [];
    }

    function handleEvent(event) {
        // 会話アイテムIDを追跡
        if (event.type === "conversation.item.created" && event.item && event.item.id) {
            conversationItemIds.push(event.item.id);
        }

        // response.createdでミュート対象のIDを確定
        if (event.type === "response.created" && pendingMute) {
            muteResponseId = event.response.id;
            pendingMute = false;
            return;
        }

        var isMuted = muteResponseId && event.response_id === muteResponseId;

        switch (event.type) {
            case "session.updated":
                console.log("Voice Agent session.updated", event.session && event.session.audio);
                break;
            case "response.output_audio.delta":
                if (!isMuted) playAudioDelta(event.delta);
                break;
            case "response.audio_transcript.delta":
                watneyText += event.delta;
                break;
            case "response.audio_transcript.done":
                if (watneyText) addChatMessage("watney", watneyText);
                watneyText = "";
                break;
            case "response.done":
                // response.doneからワトニーの返答テキストを抽出
                if (!isMuted && event.response && event.response.output) {
                    for (var oi = 0; oi < event.response.output.length; oi++) {
                        var outputItem = event.response.output[oi];
                        if (outputItem.content) {
                            for (var ci = 0; ci < outputItem.content.length; ci++) {
                                var c = outputItem.content[ci];
                                if (c.transcript) {
                                    addChatMessage("watney", c.transcript);
                                } else if (c.text) {
                                    addChatMessage("watney", c.text);
                                }
                            }
                        }
                    }
                }
                if (isMuted) {
                    muteResponseId = null;
                    deleteAllConversationItems();
                }
                break;
            case "conversation.item.input_audio_transcription.completed":
                if (!event.transcript) break;
                if (!awaitingTranscript) {
                    console.log("Ignoring stale transcript:", event.transcript);
                    break;
                }
                clearTranscriptWait();

                var raw = event.transcript;
                var cleaned = stripLeadingStopPhrases(raw);
                // 表示は STT 原文のまま（加工は意図判定だけ）
                addChatMessage("user", raw);

                // 停止だけ → モーター停止＋短い返事。LLMには渡さない
                if (transcriptIsStopOnly(raw)) {
                    sendMotorStop();
                    addChatMessage("watney", "はい");
                    hardResetRealtime();
                    break;
                }

                // 積み上がりで先頭に停止語＋後ろに動作があるときだけ、内部的に停止語を無視
                if (cleaned && cleaned !== raw && MOTION_UTTERANCE_RE.test(cleaned)) {
                    sendMotorStop();
                    createIntentResponse(
                        "停止は済み。今の指示は「" + cleaned + "」だけ。stopツールは呼ぶな。短く復唱して実行せよ。"
                    );
                } else {
                    if (transcriptHasStop(raw)) sendMotorStop();
                    createIntentResponse();
                }
                break;
            case "response.function_call_arguments.done":
                handleFunctionCall(event);
                break;
            case "error":
                console.error("Voice Agent error:", event.error);
                break;
        }
    }

    function handleFunctionCall(event) {
        var name = event.name;
        var args = {};
        try { args = JSON.parse(event.arguments); } catch(e) {}
        console.log("Function call:", name, args);

        if (name === "look") {
            // カメラVision
            var video = document.getElementById("vid");
            if (video && video.videoWidth > 0) {
                var canvas = document.createElement("canvas");
                canvas.width = 640; canvas.height = 480;
                canvas.getContext("2d").drawImage(video, 0, 0, 640, 480);
                var base64 = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
                $.ajax({
                    url: "/voiceAgentLook",
                    type: "POST",
                    data: JSON.stringify({ image: base64, question: args.question || "何が見える？" }),
                    contentType: "application/json",
                    dataType: "json"
                }).done(function (data) {
                    var desc = data.description || "よく見えない";
                    ws.send(JSON.stringify({
                        type: "conversation.item.create",
                        item: { type: "function_call_output", call_id: event.call_id, output: JSON.stringify({ description: desc }) }
                    }));
                    ws.send(JSON.stringify({ type: "response.create" }));
                });
            }
        } else {
            // サーバーにコマンド送信
            $.ajax({
                url: "/voiceAgentAction",
                type: "POST",
                data: JSON.stringify({ action: name, args: args }),
                contentType: "application/json",
                dataType: "json"
            });
            // ツール結果を返してターン完了
            ws.send(JSON.stringify({
                type: "conversation.item.create",
                item: { type: "function_call_output", call_id: event.call_id, output: JSON.stringify({ status: "ok" }) }
            }));
            // ターンを閉じる（クライアント側でミュート）
            pendingMute = true;
            ws.send(JSON.stringify({
                type: "response.create",
                response: { tools: [] }
            }));
        }
    }

    // --- Start/Stop ---
    async function startVoiceAgent() {
        try {
            var resp = await fetch("/getApiKey");
            var data = await resp.json();
            apiKey = data.key;

            mediaStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });
            audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });

            var source = audioContext.createMediaStreamSource(mediaStream);
            audioProcessor = audioContext.createScriptProcessor(4096, 1, 1);
            source.connect(audioProcessor);
            // destination 直結だとマイクがスピーカーに出て次の録音に混ざる
            var silentGain = audioContext.createGain();
            silentGain.gain.value = 0;
            audioProcessor.connect(silentGain);
            silentGain.connect(audioContext.destination);
            audioProcessor.onaudioprocess = function (e) {
                if (!micSending) return;
                if (Date.now() < recordSkipUntil) return;
                audioBuffer.push(new Float32Array(e.inputBuffer.getChannelData(0)));
            };

            voiceAgentActive = true;
            updateButton();
            connect();
        } catch (err) {
            showStatusTemp("マイクの許可が必要です", "#f44", 3000);
        }
    }

    function stopVoiceAgent() {
        voiceAgentActive = false;
        talkArmed = false;
        micSending = false;
        clearTranscriptWait();
        connGen += 1;
        stopMicStream();
        if (ws) {
            try {
                ws.onclose = null;
                ws.close();
            } catch (e) {}
            ws = null;
        }
        if (mediaStream) { mediaStream.getTracks().forEach(function (t) { t.stop(); }); mediaStream = null; }
        if (audioContext) { audioContext.close(); audioContext = null; }
        nextPlayTime = 0;
        updateButton();
        hideStatus();
        if (chatLog) chatLog.style.display = "none";
    }

    function toggleVoiceAgent() {
        if (voiceAgentActive) stopVoiceAgent();
        else startVoiceAgent();
    }

    // --- Key bindings ---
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
})();
