# Student Grab

供 UKM 学生及教职员使用的雪兰莪乘车协调网站。乘客发布地点，司机接单，管理员管理账号和订单。前端、HTTP 后端、数据库结构、空数据库、测试和部署配置都在这个目录里。

## 在 Windows 上启动

1. 双击 `Start-GrabStudent.cmd`。它会寻找此电脑上的 Node.js 24 或更新版本，启动服务器并打开学生登录页。学生使用网站只需浏览器。
2. 首次启动时，命令窗口会显示管理员账号 `admin` 和本次安装单独生成的密码。保存密码，然后从页面右上角进入 **Admin sign-in**。页面右上角的 **中文** 可切换语言。
3. Windows 默认使用本机地址 `http://127.0.0.1:8787/login`。管理员入口为 `/admin/login`。启动窗口需保持打开。重新运行同一份安装会读取已有数据。需要改变端口时，复制 `.env.example` 为 `.env` 并修改 `PORT`。
4. 若主机还没有 Node.js 24 或以上版本，请从 Node.js 官方网站安装 LTS。应用使用 Node 自带的 SQLite 和 HTTP 模块，项目没有 npm 安装步骤。[Node.js](https://nodejs.org/)

忘记管理员密码时，在**服务器电脑**双击 `Administrator-Access.cmd` 选择重置。工具会要求输入 `RESET` 后才更换密码并使旧登录失效。线上部署使用下面的容器命令。

## 新账号如何获得密码

- 学生选择 **Create a student account**，填写学校邮箱、姓名和 Passenger 或 Driver 身份。司机额外填写车型、颜色和车牌。联系电话选填。
- 如果已配置学校邮件发送，注册人会在学校邮箱收到个人验证码。输入申请编号和验证码完成验证后，网站显示一组单独生成的密码。密码只显示一次。
- 未配置邮件时，学生保存申请编号，向管理员出示学校身份证件。管理员在 **Verification requests** 核对姓名、学校邮箱和编号，点击 **Issue verification code**，将个人验证码交给本人。用户在 **Finish account verification** 输入编号和验证码，即可生成密码。此方式可直接处理真实账号。
- 验证码有效期为 20 分钟，申请保留 48 小时。重新签发会使旧码失效。忘记学生密码可用 **Forgot password** 验证身份并重新生成密码。重置后原有会话会被撤销。
- 默认接受 UKM 公布的学生和教职员邮箱域名。可在 `SCHOOL_DOMAINS` 中调整。系统校验邮箱域名及验证码，管理员账号只从服务器本地创建。[UKM 官方邮箱说明](https://digital4u.ukm.my/email)

## 三个工作台

| 入口 | 使用者 | 可以做什么 |
| --- | --- | --- |
| `/passenger` | 乘客 | 填上车地点和目的地，跟踪接单、到达和行程状态，取消未开始的订单，查看历史并评价 |
| `/driver` | 司机 | 查看全雪兰莪待接订单，按上车县区筛选，接单、到达、开始及完成行程，释放订单或记录未到场 |
| `/admin` | 管理员 | 查看订单和状态，处理身份验证及账号停用或恢复，填写原因后取消异常行程 |

乘客的每个地点由自由输入的地址或地标、所属县区组成。系统接受雪兰莪九个县区，地点建议可选。乘客发单后，该订单会出现在所有已激活司机的列表，司机可以自行筛选。页面在前台自动刷新，也支持手动刷新。配对成功后，双方可查看联系资料和车辆信息。司机车费协商及实际收款不在此系统内。

## 给全校开放

学校成员需要同一个可访问的 HTTPS 地址和同一个数据库。将程序运行在一台持续在线、有持久磁盘的 Linux 服务器上，并把已获授权的域名指向该服务器。该主机需已安装 Docker Engine 和 Docker Compose，并能接受到域名的 80 和 443 端口连接。桌面启动时的回环地址只供本机使用。

1. 把项目目录复制到该服务器。复制 `.env.example` 为 `.env`，把 `SITE_DOMAIN` 设为实际域名，仅填写主机名。Compose 会从这个域名生成 HTTPS 的 `PUBLIC_ORIGIN`。如需自动校验学校邮箱，填入下节的邮件配置。
2. 在项目目录运行以下命令。第一条会启动应用和 Caddy，第二条会在当前终端显示首次生产管理员密码。

```sh
docker compose up -d --build
docker compose exec app node tools/admin.cjs create
docker compose ps
```

3. 浏览器打开 `https://你的实际域名/login`。管理员使用同域名的 `/admin/login`。可从另一台设备通过校园网络或移动网络登录，检查实际域名、证书和访问权限，再把学生入口发给同学。
4. 默认容器仅将 Caddy 的 HTTP/HTTPS 端口对外开放，应用端口仅在专用网络内监听。SQLite 使用 `ride_data` 持久卷。保留该卷即可在应用更新后继续读取原有账号和行程。若学校已有反向代理，可将 `PUBLIC_ORIGIN` 配为真实 HTTPS 来源，后端放在受控网络内。只有明确依赖受信任代理时才启用 `TRUST_PROXY=1`。

生产管理员重置命令为 `docker compose exec app node tools/admin.cjs reset`。当前终端会要求人工确认。Caddy 自动签发证书需要实际域名和可达的服务器。[Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)

## 学校邮箱自动验证

内置邮件适配器使用 Resend 的 HTTPS 接口。配置由学校或运营方控制的已验证发件域名，在 `.env` 同时填写 `RESEND_API_KEY` 和 `MAIL_FROM`。重启应用；Compose 使用 `docker compose up -d` 让更新后的环境生效。未配置发件账号时，管理员签发验证码的流程仍可使用。真实发件凭据应仅保存在部署主机。[Resend 发送接口](https://resend.com/docs/api-reference/emails/send-email)

## 数据、备份与接单规则

- `data/grabstudent.sqlite` 是初始的真实空数据库。首次启动建立本机管理员。应用不会预置学生、司机或订单。数据库表结构在 `server/schema.sql`，密码只存带盐的 scrypt 散列。
- 司机接单使用 `BEGIN IMMEDIATE` 事务和带有订单状态、司机及版本条件的 `UPDATE`。同一司机重复点击当前已接订单会收到同一份记录。一旦司机主动释放该单，数据库中的订单与司机组合主键会阻止他再次接取原单，其他司机仍可接手。同一司机同时接不同订单，或两个司机抢相同订单，只有满足条件的一次能写入。单司机活动行程和单乘客活动订单另由数据库唯一索引约束。重复提交使用请求编号去重。
- 用户会话由服务器管理。角色权限、行程归属、登录有效期与更改请求的令牌均由后端验证。前端仅保存界面语言。验证码和密码不会写入浏览器本地存储。
- 同一台服务器的本地磁盘承载数据库。若桌面位于 OneDrive 中，真实运营时可通过 `DB_PATH` 指向不参与同步的本机目录，或直接使用 Docker 的持久卷。多台电脑均通过网站连接同一个后端。[SQLite WAL](https://sqlite.org/wal.html)
- 在主机运行 `node tools/backup.cjs` 将产生一致性快照，文件默认保存在 `backups/`。容器可运行 `docker compose exec app node tools/backup.cjs /app/backups/campus-copy.sqlite`，再运行 `docker compose cp app:/app/backups/campus-copy.sqlite ./campus-copy.sqlite` 导出。每次使用不同的备份文件名。
- 恢复时，停止所有连接该数据库的服务，先备份当前状态，将快照放入一个新的数据库目录，再把 `DB_PATH` 指向它并启动服务。容器可使用新的持久卷恢复。这样可以保留旧数据以便核对。

## 验证

在项目目录运行 `node --test test/workflows.test.cjs`。测试在独立临时数据库中创建账号和订单，并启动两个独立服务器进程检验并发接单。测试覆盖注册激活、角色权限、重复发单、同时抢单、释放订单、取消、未到场、完成、评价、密码恢复、停用及数据库重新打开。邮件适配器测试使用独立测试传输，真实投递由部署方的发件账号决定。

## 项目文件

| 位置 | 内容 |
| --- | --- |
| `public/` | 登录、注册、身份验证、三个角色界面、中英文切换和静态资源 |
| `server/` | HTTP 服务、账号及会话、权限、订单流程、事务和数据库定义 |
| `tools/` | 管理员初始化或恢复、数据库备份及 Windows 运行环境查找 |
| `test/` | HTTP 工作流和并发回归测试 |
| `Dockerfile`、`compose.yaml`、`Caddyfile` | 持久化部署、HTTPS 入口及健康检查 |
