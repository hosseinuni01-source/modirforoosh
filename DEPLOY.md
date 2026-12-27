# دیپلوی مدیرفروش

## پیش‌نیاز روی سرور
- Ubuntu 24.04 (یا مشابه)، Node.js نسخه LTS ‏(20 یا 22)، Nginx
- دامنه با DNS روی Cloudflare؛ رکورد A به IP سرور

## نصب
```bash
unzip modirforoosh-backend-deploy.zip -d /var/www/modirforoosh
cd /var/www/modirforoosh
npm ci --omit=dev
cp .env.example .env
```

در `.env` حتماً `JWT_SECRET` را با یک مقدار تصادفی عوض کنید:
```bash
openssl rand -hex 32
```
`NODE_ENV=production` و `PORT=3000` بماند. فرانت‌اند و API روی یک دامنه‌اند، پس `CORS_ORIGIN` خالی می‌ماند.

## دیتابیس
```bash
npx prisma db push
```
این دستور جدول‌ها را در `prisma/prod.db` می‌سازد (طبق `DATABASE_URL`).
اگر روی سرور فعلی دیتابیس قبلی دارید، اول از آن بک‌آپ بگیرید و `DATABASE_URL` را به همان فایل اشاره دهید؛ `db push` جدول جدید اشتراک را اضافه می‌کند.

> ⚠️ اسکریپت seed دمو در این بسته نیست و نباید روی سرور اصلی اجرا شود؛ seed همه داده‌ها را پاک و اکانت‌های دمو با رمز معلوم می‌سازد.

## ساخت سوپرادمین
```bash
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='یک-رمز-قوی-حداقل-۱۰-کاراکتر' npm run admin:create
```

## اجرا با PM2
```bash
npm install -g pm2
pm2 start src/server.js --name modirforoosh
pm2 save
pm2 startup
curl http://localhost:3000/api/health
```

## Nginx (ریورس‌پروکسی)
```nginx
server {
    listen 80;
    server_name example.com www.example.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
بعد در Cloudflare حالت SSL را روی Full (Strict) بگذارید و برای سرور گواهی بگیرید (مثلاً با certbot یا Origin Certificate کلادفلر).

## بک‌آپ
دیتابیس یک فایل SQLite است (`prisma/prod.db`). روزانه از آن کپی بگیرید، مثلاً با cron:
```bash
cp /var/www/modirforoosh/prisma/prod.db /var/backups/modirforoosh-$(date +%F).db
```

## نکته‌ها
- شماره کارت و نام صاحب کارت برای پرداخت کارت‌به‌کارت داخل `public/index.html` هاردکد شده و قیمت پلن PRO ‏(۲۰۰٬۰۰۰ تومان/ماه) در `src/routes/subscription.js` است؛ قبل از انتشار درستی‌شان را تأیید کنید.
- بازیابی رمز عبور (ایمیل) و درگاه پرداخت آنلاین هنوز وجود ندارد؛ پرداخت فعلاً کارت‌به‌کارت و تأیید دستی سوپرادمین است.

## دیتابیس و محاسبه سود
- دیتابیس SQLite است و با Prisma مدیریت می‌شود؛ فایل آن `prisma/prod.db` است و ۸ جدول دارد: فروشگاه، پرداخت اشتراک، دسته‌بندی، محصول، مشتری، سفارش، خرید و هزینه.
- سود خالص فقط از سفارش‌های پرداخت‌شده حساب می‌شود: درآمد پرداخت‌شده − بهای تمام‌شده − هزینه بسته‌بندی هر سفارش (مقدار تنظیمات در لحظه ثبت سفارش ذخیره می‌شود) − هزینه‌های جانبی. سفارش‌های پرداخت‌نشده جدا به‌عنوان مطالبات گزارش می‌شوند.
- برای مقیاس بزرگ‌تر یا نوشتن همزمان زیاد، قدم بعدی مهاجرت به PostgreSQL است؛ برای شروع و سرور کوچک، SQLite کافی و بک‌آپش فقط کپی یک فایل است.
