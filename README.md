# MagSpin · 马格努斯风旋智翼

康莱德比赛项目展示网站，网站源文件位于 `docs/`。

**[点击直接预览网站](https://lst20101025-droid.github.io/Cornad_Magspin/)**

## 预览

双击 `docs/index.html` 即可离线预览，无需安装依赖或构建。也可运行：

```text
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

然后打开 http://127.0.0.1:8000/。

## 在线发布

GitHub Pages 已启用，使用 `main` 分支的 `/docs` 目录。后续推送该目录的更新后会自动重新发布；构建状态见仓库 Settings → Pages。

## 网站内容

- Story：团队英文故事与四位成员的照片、职位和分工。
- Model：真实 CAD 机头直接嵌入首页；拖动旋转，滑条或按钮控制分解，按钮和键盘控制缩放。页面上下滚动自然浏览。
- Brand：预留团队后续确认的品牌素材。

字体、3D 依赖和资源均保存在本地，来源与许可见 `docs/licenses/`。网页仅包含展示用机头网格和备用渲染，不包含原始 CAD、仿真包或内部工作文件。
