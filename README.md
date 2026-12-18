# 🃏 干瞪眼 · 好友线上联机版

随时随地跟朋友各在各家联机打【干瞪眼】，内置经典东北口头禅快捷语音（**滚犊子儿！**、**干瞪眼了吧！**、**快点儿吧，花儿都谢了！** 等），手机和电脑浏览器都能直接打开玩。

## 1. 本地启动

```bash
cd gan-deng-yan-online
npm install
npm start
```

打开浏览器访问 `http://localhost:3000` 即可体验（支持添加 AI 人机陪玩，一个人也能先试玩）。

## 2. 跟不同家里的朋友线上联机（两种方式）

### 方式 A：零注册秒开公网链接（推荐临时约局）
在你自己电脑上保持 `npm start` 运行，然后新开一个终端窗口运行任意一种内网穿透，生成公网 `https://...` 链接发给微信群里的朋友即可：

- **使用 Cloudflare Tunnel（免费、免注册、速度快）：**
  ```bash
  brew install cloudflared   # 如果还没安装
  cloudflared tunnel --url http://localhost:3000
  ```
  复制终端输出的 `https://xxxx.trycloudflare.com` 链接，自己打开创建房间，点击右上角 **「复制链接」** 发给朋友，朋友手机/电脑点开直接进房！

### 方式 B：免费部署到云端（推荐长期固定约局）
项目已内置 `render.yaml`，直接把 `gan-deng-yan-online` 推送到 GitHub 后：
1. 登录 [Render.com](https://render.com) → **New + → Blueprint**（或 Web Service）。
2. 选择该仓库，自动识别 `npm install` 和 `npm start`，部署完成后就会得到一个永久的 `https://xxx.onrender.com` 网址，随时发给朋友开桌！
