# 沿路画 · Route Art

[打开网页](https://yanningqiu.github.io/route-art/) · [中文图文指南（PDF）](https://yanningqiu.github.io/route-art/Route_Art_Guide.pdf?v=sf1) · [查看六条示例](https://yanningqiu.github.io/route-art/routes.png)

选一个图形，让浏览器沿着步行路网寻找相似的跑步或散步路线。可以自由寻找起点和长度，也可以给定起点、终点、一个必经点与目标里程。

![来自 Delft 和旧金山的六条图形路线](docs/routes.png)

## 第一次试试

1. 打开网页，默认显示 Delft · 代尔夫特及周边的 4.16 km 爱心环线。点形状卡可换图形。
2. 保留「区域内自由寻找」和「不限里程」，点「生成路线」。
3. 点「只看轨迹」看图形，再切回「北向地图」检查走向。有达标路线时，可以导出 GPX 或 GeoJSON。

想在旧金山规划路线，在「数据范围」选择「旧金山 · 全市及周边」。自由寻找会先从全市挑选路口较密的片区。若要在指定街区起跑，取消「区域内自由寻找」后放大地图选点。

共 103 类图形。「泛类搜索」支持狗、猫、兔子、鸭、鱼、蝴蝶、树、爱心、汽车和房子。没有通过时可点「继续搜索」换一批方案。

## 路线怎么生成

程序把道路和路口组成网络，在多个位置、朝向和比例上放置轮廓。搜索会重点保留关键部位，例如鱼的尾柄、爱心的凹口。候选路线沿已有路段连接。接近目标时还会尝试替换局部路段，再检查长度、重走和轮廓误差。所有判断都在浏览器内完成。

达标是几何筛选结果。路网可能不完整或已过时，出行前请自行核对过街点、通行权限和临时封闭情况。此工具不提供实时导航。历史街道样本仅供图形实验。

## 数据与隐私

页面由 GitHub Pages 托管。切换城市会下载相应路网，坐标和生成的路线由浏览器处理。「分享网页」只分享首页。主动查询 Overpass 时会发送查询范围，可能透露大致位置。也可在本地导入 Overpass JSON。

路网及市界 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，衍生数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。可在 [work/data](work/data) 获取网页所用的本地数据，[local.js](work/local.js) 包含解码和切片方法。

- 代尔夫特、鹿特丹、海牙来自 [Geofabrik Zuid-Holland](https://download.geofabrik.de/europe/netherlands/zuid-holland.html)，快照时间 2026-12-28 21:21 UTC。
- 旧金山使用 [BBBike San Francisco](https://download.bbbike.org/osm/bbbike/SanFrancisco/) 的 OSM 快照（2026-12-26 00:00 UTC），覆盖半岛市区、湾内岛屿和部分周边，共 296,946 个候选步行路段。蓝线是 [OSM 市界](https://www.openstreetmap.org/relation/111968) 在数据框内的范围。岛屿之间或与市区之间未必有步行连接。
- TU Delft 校园使用 [DSOL 的校园样本](https://github.com/averbraeck/dsol/tree/main/dsol-demo/src/main/resources/osm)。
- Delft 历史街道来自 [MaaSSim 的历史路网](https://github.com/RafalKucharskiPK/MaaSSim/blob/master/data/graphs/Delft.graphml)，行人通行信息不完整。

前 100 个图形的轮廓来自项目提供的 SVG。以上 ODbL 说明仅针对路网及市界数据，原图形未另附开放许可。

## 本地构建

使用 Node.js 24 执行 `node build.cjs`，生成的静态网页在 `docs/`。在项目根目录执行 `python3 -m http.server 8000 --directory docs`，然后在浏览器访问 localhost 的 8000 端口。算法在 [work/engine.js](work/engine.js)，类别特征在 [work/profiles.json](work/profiles.json)。无需地图密钥或后端服务器。
