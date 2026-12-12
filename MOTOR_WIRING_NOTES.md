# Watney モーター配線トラブルシューティング記録

## 概要

WatneyのDRV8833モータードライバで、前進/後退はできるが旋回できない問題を調査・修正した記録。

---

## システム構成

```mermaid
graph LR
    RPI[Raspberry Pi] -->|GPIO 25| DRV[DRV8833]
    RPI -->|GPIO 24| DRV
    RPI -->|GPIO 27| DRV
    RPI -->|GPIO 17| DRV
    RPI -->|GPIO 13| DRV
    DRV -->|OUT1, OUT2| LM[左モーター x2]
    DRV -->|OUT3, OUT4| RM[右モーター x2]
```

---

## DRV8833 ピンマッピング

```mermaid
graph TD
    subgraph "Raspberry Pi GPIO"
        G25[GPIO 25]
        G24[GPIO 24]
        G27[GPIO 27]
        G17[GPIO 17]
        G13[GPIO 13 - Enable]
    end

    subgraph "DRV8833 入力"
        IN1[IN1 - ChA]
        IN2[IN2 - ChA]
        IN3[IN3 - ChB]
        IN4[IN4 - ChB]
        SLP[nSLEEP]
    end

    subgraph "DRV8833 出力"
        OUT1[OUT1 - ChA]
        OUT2[OUT2 - ChA]
        OUT3[OUT3 - ChB]
        OUT4[OUT4 - ChB]
    end

    subgraph "モーター"
        LF[左前モーター]
        LR[左後モーター]
        RF[右前モーター]
        RR[右後モーター]
    end

    G25 --> IN1
    G24 --> IN2
    G27 --> IN3
    G17 --> IN4
    G13 --> SLP

    OUT1 --> LF
    OUT2 --> LF
    OUT1 --> LR
    OUT2 --> LR
    OUT3 --> RF
    OUT4 --> RF
    OUT3 --> RR
    OUT4 --> RR
```

---

## rover.conf 最終設定

```ini
[LEFTMOTOR]
ForwardPin=25
ReversePin=24

[RIGHTMOTOR]
ForwardPin=27
ReversePin=17

EnablePin=13
```

**注意**: ここでの「LEFT/RIGHT」はソフトウェア上の論理名。物理的にどちらの車輪を制御するかは、DRV8833出力への接続で決まる。

---

## 発見された問題

### 問題1: DRV8833のピン制御方式

#### 症状
- 前進/後退はできるが旋回できない（特定ピン組み合わせでのみ動作）

#### 原因
`motor.py` で非駆動ピンに `set_PWM_dutycycle(pin, 0)` を使用していた。DRV8833はこれを正しいLOWレベルとして認識せず、モーターが動作しない場合があった。

#### DRV8833 の動作真理値表

| IN1 | IN2 | モーター動作 |
|-----|-----|-------------|
| PWM | **GPIO LOW** | 正転（PWM速度） |
| **GPIO LOW** | PWM | 逆転（PWM速度） |
| LOW | LOW | コースト（惰性停止） |
| HIGH | HIGH | ブレーキ |

```mermaid
graph TD
    subgraph "修正前（動作しない場合あり）"
        A1[forwardPin] -->|set_PWM_dutycycle 70| A2[PWM出力]
        A3[reversePin] -->|set_PWM_dutycycle 0| A4[PWM 0% ≠ 確実なLOW]
    end

    subgraph "修正後（正常動作）"
        B1[forwardPin] -->|set_PWM_dutycycle 70| B2[PWM出力]
        B3[reversePin] -->|set_mode OUTPUT + write 0| B4[確実なGPIO LOW]
    end
```

#### 修正内容 (`motor.py`)

```python
# 修正前
def stop(self):
    self.gpio.set_PWM_dutycycle(self.forwardPin, 0)  # DRV8833に不十分
    self.gpio.set_PWM_dutycycle(self.reversePin, 0)

# 修正後
def __pinLow(self, pin):
    self.gpio.set_PWM_dutycycle(pin, 0)
    self.gpio.set_mode(pin, pigpio.OUTPUT)
    self.gpio.write(pin, 0)  # 明示的GPIO LOW

def __pinPWM(self, pin, dutyCycle):
    self.gpio.set_PWM_frequency(pin, self.pwmFrequency)
    self.gpio.set_PWM_range(pin, 100)
    self.gpio.set_PWM_dutycycle(pin, dutyCycle)
```

---

### 問題2: モーター出力配線の誤り

#### 症状
- ソフトウェアを修正しても旋回不可能
- 前進/後退は正常

#### 原因
モーターの2本の線が、1つのチャンネルの出力ペア（OUT1+OUT2）に収まっておらず、2つのチャンネルにまたがって接続されていた。

```mermaid
graph LR
    subgraph "誤った配線（旋回不可）"
        direction LR
        O1_bad[OUT1 ChA] --- LMA[左モーター線A]
        O3_bad[OUT3 ChB] --- LMB[左モーター線B]
        O2_bad[OUT2 ChA] --- RMA[右モーター線A]
        O4_bad[OUT4 ChB] --- RMB[右モーター線B]
    end
```

```mermaid
graph LR
    subgraph "正しい配線（旋回可能）"
        direction LR
        O1_ok[OUT1 ChA] --- LMA2[左モーター線A]
        O2_ok[OUT2 ChA] --- LMB2[左モーター線B]
        O3_ok[OUT3 ChB] --- RMA2[右モーター線A]
        O4_ok[OUT4 ChB] --- RMB2[右モーター線B]
    end
```

#### なぜ前進/後退だけ動いたか

```mermaid
graph TD
    subgraph "前進時（両チャンネル同方向）"
        F_OUT1[OUT1 = +V] -.->|電位差あり| F_OUT3[OUT3 = -V]
        F_OUT2[OUT2 = -V] -.->|電位差あり| F_OUT4[OUT4 = +V]
        F_NOTE[モーターに電圧かかる → 回転する]
    end

    subgraph "旋回時（チャンネル逆方向）"
        T_OUT1[OUT1 = +V] -.->|電位差なし| T_OUT3[OUT3 = +V]
        T_OUT2[OUT2 = -V] -.->|電位差なし| T_OUT4[OUT4 = -V]
        T_NOTE[モーターに電圧かからない → 回転しない]
    end
```

チャンネルをまたいで接続すると、モーターにかかる電圧は `OUT_A - OUT_B` の差分になる。両チャンネルが同方向なら差が生じるが、逆方向だと差がゼロになり電流が流れない。

---

## 教訓

1. **DRV8833** はH-Bridge IC。1つのモーターの2本の線は必ず**同一チャンネルの出力ペア**（OUT1+OUT2 または OUT3+OUT4）に接続する
2. **pigpio** の `set_PWM_dutycycle(pin, 0)` は DRV8833にとって確実なLOWにならない場合がある。非駆動ピンは `set_mode(OUTPUT)` + `write(0)` で明示的にLOWにする
3. モーターの回転方向（前進/後退）は `rover.conf` の `ForwardPin` / `ReversePin` を入れ替えることで調整可能。配線変更不要
