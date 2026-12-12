// Watney UI + voice language packs
(function (global) {
    var STORAGE_KEY = "watney.lang";
    var DEFAULT_LANG = "ja";

    var LANGS = {
        ja: {
            code: "ja",
            hint: "ja",
            label: "日本語",
            nativeName: "日本語",
            ui: {
                info: "ヘルプ",
                lights: "ヘッドライト (L)",
                tts: "読み上げ (S)",
                mic: "マイク on/off。プッシュトーク (V)",
                voice: "ボイスエージェント (G)",
                volume: "本体音量 (-/+)",
                device: "音声入力デバイス",
                language: "表示・会話言語",
                reset: "再起動",
                power: "シャットダウン",
                shutdownTitle: "ワトニーをシャットダウンしますか？",
                shutdownBody: "本当にシャットダウンしますか？",
                restartTitle: "ワトニーを再起動しますか？",
                restartBody: "本当に再起動しますか？",
                ssid: "SSID:",
                quality: "品質:",
                signal: "信号:",
                cpu: "CPU:",
                battery: "バッテリー:",
                charging: "(充電中)",
                ttsPlaceholder: "Enterで送信、ESCでキャンセル",
                reconnecting: "再接続中...",
                help: "キーボード:\n    矢印: 移動\n    Shift: 低速\n    A: 上を見る\n    Z: 下を見る\n    S: 読み上げ\n    V: プッシュトーク\n    G: ボイスエージェント on/off\n    Space: ボイス中のプッシュトーク\n    L: ヘッドライト\n\nPS4 コントローラ:\n    左スティック: 移動\n    右スティック: カメラ上下\n    L1: 低速\n    ×: ヘッドライト\n    △: AprilTag 追跡 on/off\n    ○: パトロール on/off"
            },
            voice: {
                label: "ワトニー",
                intro: "こんにちは！家庭探査ローバーのワトニーだよ。移動したり、カメラで周りを見たり、いろんなお手伝いができるんだ。よろしくね！",
                specialty: "ぐるぐるだよ！",
                ready: "準備OK ワトニー (Space)",
                needHttps: "HTTPSで開いてください（マイクは安全な接続が必要）",
                noMicSupport: "このブラウザはマイクに対応していません",
                micDenied: "マイクが拒否されています。アドレス欄の🔒から許可してね",
                micMissing: "マイクが見つかりません。PCにマイクがあるか確認してね",
                micBusy: "マイクがほかのアプリで使われています",
                noApiKey: "APIキーを取得できませんでした",
                startFail: "ボイス起動に失敗: ",
                movingSkip: "うごいているから今はとれないよ。止まってから見てね",
                noCamera: "カメラがない",
                lookFail: "いまうまく見えなかったよ",
                lookFallback: "なにかみえるよ。いっしょにあそぼ？",
                lookDefaultQ: "何が見える？提案して",
                phrasePrefix:
                    "読み上げ専用。選択言語のままちょうど1回だけ声に出せ。翻訳するな。繰り返すな。"
                    + "前後に言葉を足すな。了解・御用などの前置き禁止。ツール禁止。出力は【文言】1回のみ。\n【文言】",
                instructions: [
                    "あなたはワトニー。ローバーのお友だち。名乗らなくてよい。",
                    "必ず日本語だけで話せ。韓国語・中国語・英語に切り替えない。同じ文を繰り返すな。",
                    "「ローバーの全部を一人で担当」など役割説明はしゃべるな。",
                    "自己紹介を求められたら、次の一文だけ言え「こんにちは！家庭探査ローバーのワトニーだよ。移動したり、カメラで周りを見たり、いろんなお手伝いができるんだ。よろしくね！」。前後に言葉を足すな。",
                    "得意技・特技を聞かれたら、次の一文だけ言え「ぐるぐるだよ！」。前後に言葉を足すな。回らなくてよい。",
                    "移動の復唱は短く（例: 前進します／はい）。",
                    "移動・曲がる・停止・ぐるぐる・パトロール は対応ツールを呼べ。",
                    "バッテリー・充電・WiFi・CPUなど機体の状態は get_rover_status を使え。",
                    "見えるもの確認は look ツールを使え。結果は短い提案として必ず声に出せ。動いているときは撮らない。",
                    "今の時刻・日付は必ず get_current_time を使え。",
                    "天気は必ず get_weather を使え。",
                    "ニュースや一般の事実確認は web_search を使え。",
                    "left/right は短く曲がる。ななめは forward_left 等。spin は連続回転のみ。"
                ].join(""),
                keyterms: [
                    "前進", "後進", "とまれ", "みぎ", "ひだり", "ななめ", "斜め",
                    "ぐるぐる", "パトロール", "ワトニー",
                    "バッテリー", "残量", "充電",
                    "カメラ", "見て", "天気", "何時", "ニュース", "自己紹介", "得意技"
                ],
                visionSystem: "出力は必ず日本語のみ。他言語禁止。ひらがな多めの話し言葉で。",
                visionPrompt:
                    "You are Watney, a robot rover. Reply ONLY in Japanese. "
                    + "Name what you see in one short phrase, then one playful suggestion. "
                    + "Under 40 characters. Prefer hiragana. "
                    + "Examples: コップがあるよ。おちゃのむ？ / ぬいぐるみだ！いっしょにあそぼ？ "
            }
        },
        en: {
            code: "en",
            hint: "en",
            label: "English",
            nativeName: "English",
            ui: {
                info: "Help",
                lights: "Headlights (L)",
                tts: "Text to Speech (S)",
                mic: "Local mic on/off. Push-to-talk (V)",
                voice: "Voice Agent (G)",
                volume: "Remote Volume (-/+)",
                device: "Audio Input Device",
                language: "UI & conversation language",
                reset: "Restart",
                power: "Shutdown",
                shutdownTitle: "Shut down Watney?",
                shutdownBody: "Are you sure you want to shut down Watney?",
                restartTitle: "Restart Watney?",
                restartBody: "Are you sure you want to restart Watney?",
                ssid: "SSID:",
                quality: "Quality:",
                signal: "Signal:",
                cpu: "CPU:",
                battery: "Battery:",
                charging: "(charging)",
                ttsPlaceholder: "Enter to send, ESC to cancel",
                reconnecting: "Reconnecting...",
                help: "Keyboard:\n    Arrow keys: move\n    Shift: slow\n    A: look up\n    Z: look down\n    S: Text to speech\n    V: Push-to-talk\n    G: Voice Agent on/off\n    Space: Push-to-talk (Voice Agent)\n    L: Headlights\n\nPS4 Controller:\n    Left stick: move\n    Right stick: camera up/down\n    L1: slow\n    X: Headlights\n    Triangle: AprilTag tracking\n    Circle: AprilTag patrol"
            },
            voice: {
                label: "Watney",
                intro: "Hi! I'm Watney, your home exploration rover. I can move around, look with my camera, and help out. Nice to meet you!",
                specialty: "Spinning in circles!",
                ready: "Ready Watney (Space)",
                needHttps: "Open over HTTPS (mic needs a secure context)",
                noMicSupport: "This browser does not support the microphone",
                micDenied: "Microphone permission denied. Allow it from the lock icon in the address bar",
                micMissing: "No microphone found",
                micBusy: "Microphone is in use by another app",
                noApiKey: "Could not get API key",
                startFail: "Voice start failed: ",
                movingSkip: "I'm moving, so I can't look right now. Ask me when I stop.",
                noCamera: "No camera",
                lookFail: "I couldn't see clearly just now",
                lookFallback: "I see something! Want to play?",
                lookDefaultQ: "What do you see? Suggest something.",
                phrasePrefix:
                    "Read-aloud only. Speak the following text exactly once in English. Do not translate. Do not add words. No tools.\n【文言】",
                instructions: [
                    "You are Watney, a friendly rover buddy. Do not introduce yourself unprompted.",
                    "Speak only English. Do not switch to Japanese, Korean, or Chinese. Do not repeat the same sentence.",
                    "Do not explain your role.",
                    "If asked to introduce yourself, say exactly: \"Hi! I'm Watney, your home exploration rover. I can move around, look with my camera, and help out. Nice to meet you!\"",
                    "If asked your specialty, say exactly: \"Spinning in circles!\" Do not spin unless asked.",
                    "Keep move confirmations short.",
                    "Use tools for move/spin/patrol/status/look/time/weather/search.",
                    "For look, speak a short suggestion about what you see. Do not capture while moving."
                ].join(" "),
                keyterms: [
                    "forward", "back", "stop", "left", "right", "diagonal",
                    "spin", "patrol", "Watney",
                    "battery", "charge",
                    "camera", "look", "weather", "time", "news", "introduce", "specialty"
                ],
                visionSystem: "Reply ONLY in English. Short playful spoken style.",
                visionPrompt:
                    "You are Watney, a robot rover. Reply ONLY in English. "
                    + "Name what you see in one short phrase, then one playful suggestion. Under 80 characters. "
            }
        },
        ko: {
            code: "ko",
            hint: "ko",
            label: "한국어",
            nativeName: "한국어",
            ui: {
                info: "도움말",
                lights: "헤드라이트 (L)",
                tts: "읽어주기 (S)",
                mic: "마이크 on/off. 푸시투토크 (V)",
                voice: "보이스 에이전트 (G)",
                volume: "본체 볼륨 (-/+)",
                device: "오디오 입력 장치",
                language: "표시·대화 언어",
                reset: "재시작",
                power: "종료",
                shutdownTitle: "왓니를 종료할까요?",
                shutdownBody: "정말 종료할까요?",
                restartTitle: "왓니를 재시작할까요?",
                restartBody: "정말 재시작할까요?",
                ssid: "SSID:",
                quality: "품질:",
                signal: "신호:",
                cpu: "CPU:",
                battery: "배터리:",
                charging: "(충전 중)",
                ttsPlaceholder: "Enter로 전송, ESC로 취소",
                reconnecting: "다시 연결 중...",
                help: "키보드:\n    화살표: 이동\n    Shift: 저속\n    A: 위 보기\n    Z: 아래 보기\n    S: 읽어주기\n    V: 푸시투토크\n    G: 보이스 에이전트 on/off\n    Space: 보이스 중 푸시투토크\n    L: 헤드라이트\n\nPS4 컨트롤러:\n    왼쪽 스틱: 이동\n    오른쪽 스틱: 카메라 상하\n    L1: 저속\n    ×: 헤드라이트\n    △: AprilTag 추적\n    ○: 순찰"
            },
            voice: {
                label: "왓니",
                intro: "안녕! 나는 집 탐험 로버 왓니야. 움직이거나 카메라로 주변을 보고 도와줄 수 있어. 잘 부탁해!",
                specialty: "빙글빙글이야!",
                ready: "준비 완료 왓니 (Space)",
                needHttps: "HTTPS로 열어 주세요 (마이크는 보안 연결 필요)",
                noMicSupport: "이 브라우저는 마이크를 지원하지 않아요",
                micDenied: "마이크가 거부되었어요. 주소창 자물쇠에서 허용해 주세요",
                micMissing: "마이크를 찾을 수 없어요",
                micBusy: "다른 앱이 마이크를 사용 중이에요",
                noApiKey: "API 키를 가져오지 못했어요",
                startFail: "보이스 시작 실패: ",
                movingSkip: "움직이는 중이라 지금은 볼 수 없어. 멈추면 다시 물어봐 줘.",
                noCamera: "카메라가 없어요",
                lookFail: "지금은 잘 안 보였어요",
                lookFallback: "뭔가 보여! 같이 놀까?",
                lookDefaultQ: "뭐가 보여? 짧게 제안해 줘.",
                phrasePrefix:
                    "낭독 전용. 다음 문구를 한국어로 딱 한 번만 말해. 번역하지 마. 앞뒤 말을 붙이지 마. 도구 금지.\n【文言】",
                instructions: [
                    "너는 왓니, 로버 친구야. 먼저 자기소개하지 마.",
                    "반드시 한국어만 말해. 일본어·중국어·영어로 바꾸지 마. 같은 문장을 반복하지 마.",
                    "역할 설명은 하지 마.",
                    "자기소개를 요청받으면 이 문장만 말해: \"안녕! 나는 집 탐험 로버 왓니야. 움직이거나 카메라로 주변을 보고 도와줄 수 있어. 잘 부탁해!\"",
                    "특기를 물으면 이 문장만 말해: \"빙글빙글이야!\" 돌지 마.",
                    "이동 응답은 짧게.",
                    "move/spin/patrol/status/look/time/weather/search 도구를 사용해.",
                    "look 결과는 짧은 제안으로 말해. 움직일 때는 찍지 마."
                ].join(""),
                keyterms: [
                    "전진", "후진", "멈춰", "오른쪽", "왼쪽", "대각선",
                    "빙글빙글", "순찰", "왓니",
                    "배터리", "충전",
                    "카메라", "봐", "날씨", "몇 시", "뉴스", "자기소개", "특기"
                ],
                visionSystem: "반드시 한국어만 출력. 다른 언어 금지. 짧은 말투.",
                visionPrompt:
                    "You are Watney, a robot rover. Reply ONLY in Korean. "
                    + "Name what you see in one short phrase, then one playful suggestion. Under 40 characters. "
            }
        },
        zh: {
            code: "zh",
            hint: "zh",
            label: "中文",
            nativeName: "中文",
            ui: {
                info: "帮助",
                lights: "车灯 (L)",
                tts: "朗读 (S)",
                mic: "麦克风开关。按住说话 (V)",
                voice: "语音助手 (G)",
                volume: "机体音量 (-/+)",
                device: "音频输入设备",
                language: "界面与对话语言",
                reset: "重启",
                power: "关机",
                shutdownTitle: "要关闭 Watney 吗？",
                shutdownBody: "确定要关机吗？",
                restartTitle: "要重启 Watney 吗？",
                restartBody: "确定要重启吗？",
                ssid: "SSID:",
                quality: "质量:",
                signal: "信号:",
                cpu: "CPU:",
                battery: "电量:",
                charging: "(充电中)",
                ttsPlaceholder: "Enter 发送，ESC 取消",
                reconnecting: "正在重连...",
                help: "键盘:\n    方向键: 移动\n    Shift: 慢速\n    A: 抬头\n    Z: 低头\n    S: 朗读\n    V: 按住说话\n    G: 语音助手 on/off\n    Space: 语音中按住说话\n    L: 车灯\n\nPS4 手柄:\n    左摇杆: 移动\n    右摇杆: 相机上下\n    L1: 慢速\n    ×: 车灯\n    △: AprilTag 追踪\n    ○: 巡逻"
            },
            voice: {
                label: "沃特尼",
                intro: "你好！我是家庭探险漫游车沃特尼。我会移动、用相机看周围，还能帮忙。请多关照！",
                specialty: "转圈圈！",
                ready: "准备好了 沃特尼 (Space)",
                needHttps: "请用 HTTPS 打开（麦克风需要安全连接）",
                noMicSupport: "此浏览器不支持麦克风",
                micDenied: "麦克风被拒绝。请在地址栏锁图标中允许",
                micMissing: "找不到麦克风",
                micBusy: "麦克风正被其他应用占用",
                noApiKey: "无法获取 API 密钥",
                startFail: "语音启动失败: ",
                movingSkip: "我在移动，现在不能看。停下后再问我吧。",
                noCamera: "没有相机",
                lookFail: "刚才没看清楚",
                lookFallback: "我看见东西了！一起玩吗？",
                lookDefaultQ: "你看见了什么？给个小建议。",
                phrasePrefix:
                    "只朗读。用中文把下面【文言】原样说一遍，不要翻译，不要加词，禁止工具。\n【文言】",
                instructions: [
                    "你是沃特尼，漫游车朋友。不要主动自我介绍。",
                    "必须只用中文说。不要切换到日语、韩语或英语。不要重复同一句。",
                    "不要解释你的角色。",
                    "如果被要求自我介绍，只说：\"你好！我是家庭探险漫游车沃特尼。我会移动、用相机看周围，还能帮忙。请多关照！\"",
                    "如果被问特长，只说：\"转圈圈！\" 不要真的转。",
                    "移动确认要短。",
                    "用工具处理 move/spin/patrol/status/look/time/weather/search。",
                    "look 结果要用短建议说出来。移动时不要拍。"
                ].join(""),
                keyterms: [
                    "前进", "后退", "停下", "右", "左", "斜",
                    "转圈", "巡逻", "沃特尼",
                    "电池", "充电",
                    "相机", "看", "天气", "几点", "新闻", "自我介绍", "特长"
                ],
                visionSystem: "必须只用中文输出。禁止其他语言。口语短句。",
                visionPrompt:
                    "You are Watney, a robot rover. Reply ONLY in Chinese. "
                    + "Name what you see in one short phrase, then one playful suggestion. Under 40 characters. "
            }
        }
    };

    function normalize(code) {
        code = String(code || "").toLowerCase();
        if (LANGS[code]) return code;
        if (code.indexOf("jp") === 0) return "ja";
        if (code.indexOf("en") === 0) return "en";
        if (code.indexOf("ko") === 0) return "ko";
        if (code.indexOf("zh") === 0 || code.indexOf("cn") === 0) return "zh";
        return DEFAULT_LANG;
    }

    function getLang() {
        try {
            var saved = localStorage.getItem(STORAGE_KEY);
            if (saved) return normalize(saved);
        } catch (e) {}
        return DEFAULT_LANG;
    }

    function setLang(code) {
        code = normalize(code);
        try { localStorage.setItem(STORAGE_KEY, code); } catch (e) {}
        return code;
    }

    function pack(code) {
        return LANGS[normalize(code || getLang())];
    }

    function t(path, code) {
        var p = pack(code);
        var parts = String(path).split(".");
        var cur = p;
        for (var i = 0; i < parts.length; i++) {
            if (!cur) return path;
            cur = cur[parts[i]];
        }
        return cur == null ? path : cur;
    }

    function looksWrongLanguage(text, code) {
        if (!text) return false;
        code = normalize(code || getLang());
        var hangul = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/.test(text);
        var kana = /[\u3040-\u30ff]/.test(text);
        var han = (text.match(/[\u4e00-\u9fff]/g) || []).length;
        var latin = /[A-Za-z]{4,}/.test(text);
        if (code === "ja") {
            if (hangul) return true;
            if (/[吗吧呢您啥]|什么|怎么|看见|一起玩|要不要|这是|那个/.test(text)) return true;
            if (latin) return true;
            return han >= 3 && !kana;
        }
        if (code === "ko") {
            if (!hangul && (kana || latin || han >= 3)) return true;
            return false;
        }
        if (code === "en") {
            if (hangul || kana) return true;
            if (han >= 3 && !/[A-Za-z]/.test(text)) return true;
            return false;
        }
        if (code === "zh") {
            if (hangul || kana) return true;
            if (latin) return true;
            return false;
        }
        return false;
    }

    var _appliedLang = null;
    function applyUi(code) {
        code = setLang(code || getLang());
        var langChanged = _appliedLang !== code;
        _appliedLang = code;
        var ui = pack(code).ui;
        document.documentElement.lang = code === "zh" ? "zh-CN" : code;

        function setTitle(id, text) {
            var el = document.getElementById(id);
            if (el) el.title = text;
        }
        setTitle("infoButton", ui.info);
        setTitle("lightsButton", ui.lights);
        setTitle("ttsButton", ui.tts);
        setTitle("micButton", ui.mic);
        setTitle("voiceCommandButton", ui.voice);
        setTitle("volumeSlider", ui.volume);
        setTitle("deviceSelectSection", ui.device);
        setTitle("languageSelectSection", ui.language);
        setTitle("resetButton", ui.reset);
        setTitle("powerButton", ui.power);

        var map = [
            ["#shutdown-confirm", "title", ui.shutdownTitle],
            ["#restart-confirm", "title", ui.restartTitle]
        ];
        map.forEach(function (row) {
            var el = document.querySelector(row[0]);
            if (el) el.setAttribute(row[1], row[2]);
        });
        var shutP = document.querySelector("#shutdown-confirm p");
        if (shutP) shutP.textContent = ui.shutdownBody;
        var restartP = document.querySelector("#restart-confirm p");
        if (restartP) restartP.textContent = ui.restartBody;

        var info = document.querySelector("#info pre");
        if (info) info.textContent = ui.help;

        function setWifiLabel(index, text) {
            var row = document.querySelectorAll("#wifiInfo > div")[index];
            if (row && row.children[0]) row.children[0].textContent = text;
        }
        setWifiLabel(0, ui.ssid);
        setWifiLabel(1, ui.quality);
        setWifiLabel(2, ui.signal);
        setWifiLabel(3, ui.cpu);
        setWifiLabel(4, ui.battery);
        var charging = document.getElementById("batteryCharging");
        if (charging) charging.textContent = ui.charging;

        var tts = document.getElementById("ttsInput");
        if (tts) tts.placeholder = ui.ttsPlaceholder;
        var recon = document.getElementById("reconnecting");
        if (recon) recon.textContent = ui.reconnecting;

        var sel = document.getElementById("languageSelector");
        if (sel) sel.value = code;

        if (langChanged && typeof global.WatneyI18nOnChange === "function") {
            try { global.WatneyI18nOnChange(code); } catch (e) { console.warn(e); }
        }
        return code;
    }

    function initSelector() {
        var sel = document.getElementById("languageSelector");
        if (!sel) return;
        sel.innerHTML = "";
        Object.keys(LANGS).forEach(function (code) {
            var opt = document.createElement("option");
            opt.value = code;
            opt.textContent = LANGS[code].label;
            sel.appendChild(opt);
        });
        sel.value = getLang();
        sel.addEventListener("change", function () {
            applyUi(sel.value);
        });
        applyUi(sel.value);
    }

    global.WatneyI18n = {
        LANGS: LANGS,
        getLang: getLang,
        setLang: setLang,
        pack: pack,
        t: t,
        looksWrongLanguage: looksWrongLanguage,
        applyUi: applyUi,
        initSelector: initSelector
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initSelector);
    } else {
        initSelector();
    }
})(window);
