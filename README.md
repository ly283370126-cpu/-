# 全场打Boss

一个现场扫码互动大屏游戏。主持人在控制台开始游戏，大屏显示 Boss、倒计时、参与人数和实时前三名，玩家用手机扫码进入 H5 后点击攻击、滑动躲避、使用随机道具。首版默认支持 50 名玩家同时参赛，最终只结算个人前三名。

## 本地运行

```bash
npm install
npm run dev
```

开发地址：

- 大屏页：`http://localhost:5173/screen/MAIN`
- 手机页：`http://localhost:5173/m/MAIN`
- 主持人页：`http://localhost:5173/host/MAIN`

默认主持人口令是 `2468`，可在 `.env` 中用 `HOST_PIN` 修改。

默认 `PUBLIC_BASE_URL=auto` 会自动识别本机局域网 IPv4 地址，让其他电脑或手机访问同一台服务。开发模式如果希望大屏二维码也指向 Vite 页面，可以临时设置 `PUBLIC_BASE_URL=http://你的电脑局域网IP:5173`。

## 正式现场落地

```bash
copy .env.example .env
npm run build
npm start
```

生产服务默认跑在 `http://localhost:3001`。如果要用公网穿透，把 `.env` 里的 `PUBLIC_BASE_URL` 改成穿透后的 HTTPS 域名，例如：

```env
PUBLIC_BASE_URL=https://game.example.com
PORT=3001
MAX_PLAYERS=50
ROUND_SECONDS=75
HOST_PIN=2468
MOCK_AUTH=true
```

不接公网穿透时保持 `PUBLIC_BASE_URL=auto` 即可，项目启动时会自动生成类似 `http://192.168.x.x:3001` 的扫码地址。公网穿透建议使用固定 HTTPS 域名。现场流程：

1. 现场电脑启动 `npm start`。
2. 大屏打开 `http://localhost:3001/screen/MAIN`，二维码会自动指向这台电脑的局域网地址。
3. 主持人打开 `http://localhost:3001/host/MAIN`。
4. 如果使用公网穿透，把公网 HTTPS 域名转发到 `localhost:3001`，并把 `PUBLIC_BASE_URL` 改成该 HTTPS 域名。
5. 玩家用微信扫码进入手机端。

## 微信授权

当前实现默认 `MOCK_AUTH=true`，玩家仍然扫二维码进入，但系统会模拟微信入口，玩家输入昵称和选择头像即可加入，适合彩排和无公众号配置的现场。

正式微信网页授权需要公众号 AppID/AppSecret、网页授权回调域名、HTTPS 公网域名。关闭 `MOCK_AUTH` 后，大屏二维码会指向 `/api/wechat/login/MAIN`，玩家必须从微信扫码授权后才能进入手机端。

## 测试

```bash
npm test
```

启动生产服务后可以跑 50 人模拟：

```bash
npm run build
npm start
# 新开一个终端
npm run simulate
```

可配置模拟人数：

```bash
$env:SIM_PLAYERS=50; npm run simulate
```

## 配置项

- `PORT`：服务端口，默认 `3001`
- `PUBLIC_BASE_URL`：二维码和手机入口地址，默认 `auto` 自动识别局域网 IPv4；公网穿透时填写 HTTPS 域名
- `MAX_PLAYERS`：每轮参赛人数，默认 `50`
- `ROUND_SECONDS`：每局秒数，默认 `75`
- `HOST_PIN`：主持人控制台口令
- `MOCK_AUTH`：是否使用彩排登录，默认 `true`
