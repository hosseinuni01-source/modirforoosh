# مشارکت و کنترل نسخه

## شاخه‌ها

- `main`: نسخه پایدار و قابل تحویل؛ فقط از طریق Pull Request به‌روز می‌شود.
- `develop`: شاخه یکپارچه‌سازی تغییرات بعدی.
- `feature/<name>`: هر قابلیت جدید روی شاخه جدا، مثل `feature/password-recovery`.
- `fix/<name>`: رفع اشکال، مثل `fix/order-stock-race`.

## پیام کامیت

از قالب Conventional Commits استفاده می‌شود:

```
feat(orders): add packaging cost snapshot
fix(auth): normalize email before duplicate check
docs(readme): add local setup steps
test(helpers): cover plan and attribute helpers
chore(ci): add GitHub Actions workflow
```

## نسخه‌بندی

نسخه‌ها با Semantic Versioning شماره‌گذاری می‌شوند: `MAJOR.MINOR.PATCH`
(مثل `v1.0.0`). هر انتشار در `CHANGELOG.md` ثبت و روی گیت‌هاب برچسب (tag) می‌خورد.

## قبل از ارسال تغییر

```bash
npm ci
npm test
```

خط لوله CI روی هر push و Pull Request همین بررسی‌ها را به‌صورت خودکار اجرا می‌کند.
فایل `.env`، دیتابیس و `node_modules` هرگز کامیت نمی‌شوند (در `.gitignore` هستند).
