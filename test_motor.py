#!/usr/bin/env python3
"""
Motor test v6 - Correct channel mapping after rewiring.

ChA(left):  IN1=GPIO25, IN2=GPIO24
ChB(right): IN3=GPIO27, IN4=GPIO17
Enable: GPIO13

  W: Forward    S: Backward
  A: Turn left  D: Turn right
  Space: Stop   q: Quit
"""
import pigpio, sys, tty, termios

gpio = pigpio.pi()
if not gpio.connected:
    print("GPIO not connected"); sys.exit(1)

EN = 13
# ChA = left: IN1=25, IN2=24
# ChB = right: IN3=27, IN4=17
CHA_IN1 = 25
CHA_IN2 = 24
CHB_IN1 = 27
CHB_IN2 = 17

PINS = [CHA_IN1, CHA_IN2, CHB_IN1, CHB_IN2]

for p in PINS:
    gpio.set_mode(p, pigpio.OUTPUT)
    gpio.write(p, 0)
gpio.set_mode(EN, pigpio.OUTPUT)
gpio.write(EN, 0)

def stop():
    gpio.write(EN, 0)
    for p in PINS:
        gpio.write(p, 0)

def drive(cha_fwd, chb_fwd):
    stop()
    if cha_fwd:
        gpio.write(CHA_IN1, 1)  # 25=H
        gpio.write(CHA_IN2, 0)  # 24=L
    else:
        gpio.write(CHA_IN1, 0)  # 25=L
        gpio.write(CHA_IN2, 1)  # 24=H
    if chb_fwd:
        gpio.write(CHB_IN1, 1)  # 27=H
        gpio.write(CHB_IN2, 0)  # 17=L
    else:
        gpio.write(CHB_IN1, 0)  # 27=L
        gpio.write(CHB_IN2, 1)  # 17=H
    gpio.write(EN, 1)

print(__doc__)
old = termios.tcgetattr(sys.stdin)
try:
    tty.setraw(sys.stdin.fileno())
    while True:
        ch = sys.stdin.read(1)
        if ch == 'q': break
        if ch == ' ':
            stop()
            sys.stdout.write('\r\x1b[K[STOP]\r\n')
        elif ch == 'w':
            drive(True, True)
            sys.stdout.write('\r\x1b[K[W] Forward\r\n')
        elif ch == 's':
            drive(False, False)
            sys.stdout.write('\r\x1b[K[S] Backward\r\n')
        elif ch == 'a':
            drive(False, True)
            sys.stdout.write('\r\x1b[K[A] Turn left\r\n')
        elif ch == 'd':
            drive(True, False)
            sys.stdout.write('\r\x1b[K[D] Turn right\r\n')
        else:
            continue
        sys.stdout.flush()
except KeyboardInterrupt:
    pass
finally:
    stop()
    termios.tcsetattr(sys.stdin, termios.TCSADRAIN, old)
    gpio.stop()
    print("\nDone.")
