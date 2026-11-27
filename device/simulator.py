"""智慧温室环境监控系统 —— 设备模拟器（发布端 + 执行器）

功能：
1. 每 2 秒"采集"一次温湿度、光照、土壤湿度、CO2、烟雾，并以 JSON 发布；
2. 订阅控制指令，模拟风扇 / 加湿器 / 补光灯 / 报警器的开关；
3. 自动模式：超过阈值自动联动执行器；
4. 烟雾超标时发布报警消息，并触发蜂鸣器。

运行前：pip install paho-mqtt
运行：  python simulator.py
"""
import json
import random
import time

import paho.mqtt.client as mqtt

BROKER = "127.0.0.1"
PORT = 1884
DEVICE = "greenhouse-01"

TOPIC_DATA = "greenhouse/%s/telemetry" % DEVICE
TOPIC_STATE = "greenhouse/%s/state" % DEVICE
TOPIC_ALARM = "greenhouse/alarm"
TOPIC_CMD = "greenhouse/cmd/+"

# 阈值（可由仪表盘远程修改）
config = {"temp_high": 30.0, "humi_low": 40.0, "light_low": 200, "smoke_high": 300}

# 执行器状态
state = {"fan": False, "humidifier": False, "lamp": False, "buzzer": False}

auto_mode = True
last_alarm = False

# 环境数据
env = {"temp": 25.0, "humi": 55.0, "light": 350.0,
       "soil": 45.0, "co2": 600.0, "smoke": 10.0}


def make_client():
    """兼容 paho-mqtt 1.x 与 2.x 两种写法"""
    try:
        return mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    except AttributeError:
        return mqtt.Client()


client = make_client()


def on_connect(client, userdata, flags, rc, properties=None):
    print("[MQTT] 已连接，结果码：", rc)
    client.subscribe(TOPIC_CMD)
    print("[MQTT] 已订阅：", TOPIC_CMD)


def on_message(client, userdata, msg):
    global auto_mode
    action = msg.topic.rsplit("/", 1)[-1]
    text = msg.payload.decode("utf-8")

    if action == "config":
        try:
            config.update(json.loads(text))
            print("[配置] 更新阈值：", config)
        except ValueError:
            print("[配置] 无法解析：", text)
        return

    if action == "mode":
        auto_mode = text.strip().lower() != "manual"
        print("[模式]", "自动" if auto_mode else "手动")
        return

    if action in state:
        state[action] = text.strip().upper() in ("ON", "1", "TRUE")
        print("[执行器] %s -> %s" % (action, "ON" if state[action] else "OFF"))


client.on_connect = on_connect
client.on_message = on_message


def clamp(value, low, high):
    return max(low, min(high, value))


def step():
    """模拟环境缓慢变化，并让执行器对环境产生作用"""
    env["temp"] += random.uniform(-0.3, 0.35)
    env["humi"] += random.uniform(-0.6, 0.6)
    env["light"] += random.uniform(-20, 20)
    env["soil"] += random.uniform(-0.5, 0.5)
    env["co2"] += random.uniform(-15, 15)

    # 2% 概率出现烟雾飙升，模拟火情
    if random.random() < 0.02:
        env["smoke"] = random.uniform(320, 480)
    else:
        env["smoke"] += random.uniform(-5, 5)

    # 执行器的闭环作用
    if state["fan"]:
        env["temp"] -= 0.5
        env["humi"] -= 0.2
    if state["humidifier"]:
        env["humi"] += 0.8
    if state["lamp"]:
        env["light"] += 60

    env["temp"] = clamp(env["temp"], 15, 40)
    env["humi"] = clamp(env["humi"], 20, 85)
    env["light"] = clamp(env["light"], 50, 1000)
    env["soil"] = clamp(env["soil"], 10, 90)
    env["co2"] = clamp(env["co2"], 350, 1500)
    env["smoke"] = clamp(env["smoke"], 0, 600)


def auto_control():
    """自动联动规则"""
    if not auto_mode:
        return
    state["fan"] = env["temp"] > config["temp_high"]
    state["humidifier"] = env["humi"] < config["humi_low"]
    state["lamp"] = env["light"] < config["light_low"]
    state["buzzer"] = env["smoke"] > config["smoke_high"]


def check_alarm():
    """烟雾首次超标时发一条报警，恢复后复位"""
    global last_alarm
    over = env["smoke"] > config["smoke_high"]
    if over and not last_alarm:
        payload = {
            "type": "smoke",
            "level": "danger",
            "msg": "烟雾浓度 %.0f ppm，超过阈值 %.0f ppm" % (env["smoke"], config["smoke_high"]),
            "ts": int(time.time()),
        }
        client.publish(TOPIC_ALARM, json.dumps(payload, ensure_ascii=False))
        print("[报警]", payload["msg"])
    last_alarm = over


def main():
    client.connect(BROKER, PORT, 60)
    client.loop_start()
    print("[系统] 智慧温室模拟器已启动，Ctrl+C 退出")

    while True:
        try:
            step()
            auto_control()
            check_alarm()

            data = {"device": DEVICE, "ts": int(time.time()), **env}
            client.publish(TOPIC_DATA, json.dumps(data, ensure_ascii=False))

            client.publish(TOPIC_STATE, json.dumps(state, ensure_ascii=False))
            print("[数据] 温度 %.1f℃ 湿度 %.1f%% 光照 %.0flx 烟雾 %.0fppm"
                  % (env["temp"], env["humi"], env["light"], env["smoke"]))
            time.sleep(2)
        except KeyboardInterrupt:
            print("\n[系统] 已停止")
            break
        except Exception as exc:          # 网络异常/断线时不让程序崩溃
            print("[异常]", exc)
            time.sleep(2)

    client.loop_stop()
    client.disconnect()


if __name__ == "__main__":
    main()
