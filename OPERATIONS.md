# Direct Source Home · 订单与商家运营

## 启用顺序

1. 在测试环境先运行 `node --experimental-strip-types --test scripts/operations.test.mjs`。确认目标 Supabase 已有 001–014 和数据库备份，按变更窗口执行 `supabase/migrations/015_operations.sql` 一次。执行时刻为新订单邮件起点，历史订单不会批量触发新单邮件。
2. 在 Vercel 核对现有 Supabase、SHOPIFY_CLIENT_SECRET、SHOPIFY_API_VERSION、MESSAGE_RESEND_API_KEY、MESSAGE_EMAIL_FROM、MESSAGE_PORTAL_ORIGIN，并设置 ORDER_ADMIN_EMAIL 和随机 CRON_SECRET。核实 Shopify 商家后台应用授予订单、产品、仓库及读写库存权限，检查 app_settings.shopify_default_location_id 是否为实际目标仓库。当前仅管理该仓库。不要把密钥提交到 Git。
3. 部署并核实 /api/cron/orders 未授权请求返回 401，Admin → Orders 可见队列。使用当前安装应用的环境执行 `node --env-file=.env.local scripts/order-webhooks.mjs` 只读核对。确认主域名、应用密钥和正式站签名接收接口后，加 `--install` 注册，重复只读检查。脚本只为 directsourcehome.com 注册到 vendors.directsourcehome.com。
4. 在 Supabase 开启 Cron、pg_net 和 Vault，将同一 CRON_SECRET 存入 Vault 的 portal_cron_secret。单独执行 `supabase/order-schedule.sql`，不要在预览环境运行该正式站定时任务。每 15 分钟按更新时间补查，保留 5 分钟重叠窗口，每 24 小时扫描最近 30 天变化。每分钟仅有积压时处理队列，每轮最多 10 笔订单和 15 封邮件。检查 cron.job_run_details、net._http_response 和 Admin → Orders 的错误记录。手动同步会强制重拉最近 30 天变动。
5. 正式验收限指定测试工厂、邮箱、SKU 和测试订单。验证未扣款提示、重复事件、捕获、取消、退款、两工厂拆单、缺少映射后手工分配。核对 Resend 投递。只用测试 SKU 在 Shopify 验证库存冲突。未确认订单和结算余额与 Shopify 一致前，不登记真实付款。

## 业务边界

- 匹配顺序为人工指定、既有订单商品行归属、产品 vendor_id 元字段、平台标签、唯一工厂名称。无法匹配时手动指定，不分发给猜测的收件人。联系邮箱接收订单提醒，不包含买家地址。新单通知不代表可以出货。
- 订单金额使用店铺币种：原商品金额减分摊折扣和商品退款，不含配送费和另列税费。价格内含税时不再单拆税。佣金率按首次导入保存；旧订单保留已有费率。无法核对的退款或数量差异冻结，需人工在 Shopify 核对并同步。
- 全部剩余商品最后一次实际签收后 336 小时且已收齐款项才能结算。无签收时间可由管理员以本地时间和凭证登记。管理员按工厂和币种手动生成全部可结算余额，月份筛选仅影响明细。转账前复核并在银行手动付款，后台凭流水号登记，不发起银行转账。付款后退款以负余额冲抵后续结算。未转账时可撤销待付款批次，重新核对。
- Excel 首表，最多 1000 行，Group ID 相同的行填写相同基础资料，Colour / Size 区分规格。Overview 用 | 或换行分隔。SKU 建议使用 Excel 文本格式。图片为 HTTPS 直链或 ZIP 内 Group ID/01.jpg 等，1–12 张，按文件名数字顺序。ZIP 限 250 MB、单张上传限 8 MB。默认原文件；可选仅对 ZIP 内 JPEG/PNG 做 WebP 质量 0.95 有损转换，不变更宽高，仅保留更小结果。公网 URL 需保证 Shopify 可访问。上传只生成草稿或提交审核，不自动发布。
- 库存页只显示已关联 Shopify 的平台商品，无法核实归属、库存地点或库存项的行禁止修改。Excel 编辑 New Stock 列，保留原数量、库存 ID 和仓库标识不变。以 Shopify 为准，出现冲突刷新核对后重新提交。
