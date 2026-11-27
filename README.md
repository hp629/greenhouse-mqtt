# 基于 MQTT 的智慧温室环境监控系统

> 期末大作业 · 物联网应用开发
> 开发环境：VS Code / TRAE + Mosquitto + Git

## 1. 系统简介

本系统采用 MQTT 发布/订阅模式，构建"设备层 — 消息中间件 — 应用层"三层架构：

```
┌──────────────┐   发布 telemetry   ┌────────────┐   订阅/发布   ┌──────────────┐
│  温室设备层   │ ────────────────▶ │  Mosquitto │ ◀──────────── │   Web 仪表盘  │
│ 传感器/执行器 │ ◀──────────────── │   Broker   │ ────────────▶ │  浏览器界面   │
└──────────────┘   订阅 cmd 指令    └────────────┘   控制指令      └──────────────┘
```

- **设备层**：`device/simulator.py` 模拟温室传感器与执行器（可替换为 ESP32 等真实硬件）
- **消息中间件**：Mosquitto Broker，1883（TCP）+ 9001（WebSocket）
- **应用层**：`dashboard/` 网页仪表盘，实时展示数据、绘制曲线、控制执行器

## 2. 目录结构

```
greenhouse-mqtt/
├─ device/
│  └─ simulator.py        # 设备模拟器（发布数据、接收控制）
├─ dashboard/
│  ├─ index.html          # 仪表盘页面
│  ├─ style.css           # 样式与动画
│  └─ app.js              # MQTT 订阅、图表绘制、交互
├─ mosquitto/
│  └─ mosquitto.conf      # Broker 配置（1883 + 9001 WebSocket）
├─ design/
│  └─ 创新设计书.docx      # 设计文档
└─ README.md
```

## 3. 环境准备

### 3.1 安装 Mosquitto

1. 下载 Windows 安装包：<https://mosquitto.org/download/>
2. 安装到默认目录 `C:\Program Files\mosquitto`
3. **不需要改安装目录里的配置**（系统服务默认占用 1883）。本项目用自己的配置单独启动一个 Broker：

```ini
listener 1884
allow_anonymous true

listener 9001
protocol websockets
allow_anonymous true

persistence false
```

4. 启动 Broker（新开一个命令行窗口，用项目里的配置文件）：

```bat
"C:\Program Files\mosquitto\mosquitto.exe" -c "本项目路径\mosquitto\mosquitto.conf" -v
```

看到 `Opening websockets listen socket on port 9001` 即成功。

### 3.2 安装 Python 依赖

```bat
pip install paho-mqtt
```

## 4. 运行系统

按顺序开三个窗口：

**窗口 1：Broker**（用项目配置，端口 1884 + 9001）

```bat
"C:\Program Files\mosquitto\mosquitto.exe" -c "本项目路径\mosquitto\mosquitto.conf" -v
```

**窗口 2：设备模拟器**

```bat
cd greenhouse-mqtt\device
python simulator.py
```

**窗口 3：仪表盘**

```bat
cd greenhouse-mqtt\dashboard
python -m http.server 8000
```

浏览器打开 <http://localhost:8000>。

> 没装 Broker 也能演示：直接打开仪表盘，6 秒后自动切换"演示模式"，用本地模拟数据出图（适合先截图）。

## 5. MQTT 主题与协议

| 主题 | 方向 | 说明 |
|---|---|---|
| `greenhouse/greenhouse-01/telemetry` | 设备 → 平台 | 传感器数据（JSON） |
| `greenhouse/greenhouse-01/state` | 设备 → 平台 | 执行器状态（JSON） |
| `greenhouse/alarm` | 设备 → 平台 | 报警消息 |
| `greenhouse/cmd/fan` | 平台 → 设备 | 风扇开关 `ON` / `OFF` |
| `greenhouse/cmd/humidifier` | 平台 → 设备 | 加湿器开关 |
| `greenhouse/cmd/lamp` | 平台 → 设备 | 补光灯开关 |
| `greenhouse/cmd/buzzer` | 平台 → 设备 | 报警器开关 |
| `greenhouse/cmd/mode` | 平台 → 设备 | `auto` / `manual` |
| `greenhouse/cmd/config` | 平台 → 设备 | 阈值配置（JSON） |

**telemetry 示例**

```json
{"device":"greenhouse-01","ts":1763000000,"temp":28.6,"humi":52.3,
 "light":320,"soil":45.2,"co2":610,"smoke":12}
```

**alarm 示例**

```json
{"type":"smoke","level":"danger","msg":"烟雾浓度 380 ppm，超过阈值 300 ppm","ts":1763000000}
```

## 6. 自动联动规则

| 条件 | 执行器动作 |
|---|---|
| 温度 > 30 ℃ | 开启风扇 |
| 湿度 < 40 % | 开启加湿器 |
| 光照 < 200 lx | 开启补光灯 |
| 烟雾 > 300 ppm | 报警器响 + 推送报警 |

阈值可在仪表盘"设备控制"面板修改后下发，无需重启设备。

## 7. Git 版本管理

```bat
cd greenhouse-mqtt
git init
git add .
git commit -m "feat: 初始化智慧温室监控系统"

git checkout -b feature/dashboard-chart
git add dashboard/app.js
git commit -m "feat(dashboard): 增加温湿度趋势曲线"

git checkout main
git merge feature/dashboard-chart
git tag v1.0 -m "课程设计初版"
```

建议至少提交 5 次，覆盖：工程初始化 → 设备模拟器 → MQTT 联调 → 仪表盘 → 报警与文档。

## 8. 常见问题

| 现象 | 原因 / 解决 |
|---|---|
| 仪表盘显示"演示模式" | Broker 没启动，或 9001 端口未开放 |
| `ConnectionRefusedError` | Mosquitto 没运行，先启动 Broker |
| 中文乱码 | 确保 JSON 用 UTF-8 编码（代码已处理） |
| 9001 连不上 | `mosquitto.conf` 缺少 `protocol websockets`，或防火墙拦截 |
| 改完阈值不生效 | 需在仪表盘点"下发阈值" |
