# Өөрөө бүртгүүлэх (PR F)

Нэвтрэх хуудсанд «Бүртгүүлэх», «Google-ээр үргэлжлүүлэх», «Facebook-ээр үргэлжлүүлэх» товч гарна. Шинэ хэрэглэгч Бизнес багцыг туршилтын хоногоор (анхдагч 14) үнэгүй ашиглаад, дараа нь «Миний багц»-аас төлнө. Туршилт дуусахад хэвлэсэн QR уншигдсаар, шинээр үүсгэх, засах нь түгжигдэнэ.

Бүгд **Админ → Тохиргоо → «Хэн ч бүртгүүлж болно»** сонголтоор асна. Унтраалттай үед товчнууд харагдахгүй, гаднаас үүссэн бүртгэл ямар ч эрхгүй (хугацаа нь дууссан) байна.

## Дараалал

1. Supabase → SQL Editor-т `supabase/migrations/0015_self_signup.sql`-ийг ажиллуулна (**merge-ээс өмнө**, хуучин серверт нөлөөгүй).
2. PR-ыг merge хийнэ.
3. Доорх Supabase тохиргоог хийнэ.
4. Админ → Тохиргоо → «Хэн ч бүртгүүлж болно»-г асаагаад хадгална.

## Supabase тохиргоо (заавал)

- **Authentication → Sign In / Providers → Email:** «Allow new users to sign up» асаалттай, **«Confirm email» асаалттай** (хуурамч имэйлээр бүртгүүлэхээс хамгаална).
- **Authentication → URL Configuration:** Site URL = `https://qrmanager.munkhly.com`, Redirect URLs-д `https://qrmanager.munkhly.com/**` нэмнэ.
- **Authentication → Emails → SMTP Settings:** өөрийн SMTP (жишээ нь Resend, Gmail, Mailgun) холбоно. Supabase-ийн өгөгдмөл имэйл илгээгч цагт цөөхөн имэйл л илгээдэг тул жинхэнэ хэрэглэгчид баталгаажуулах имэйлээ авахгүй байж магадгүй.
- Хүсвэл **Authentication → Emails → Templates → Confirm signup**-ийн бичвэрийг монголоор сольж болно.
- Spam-аас: Supabase өөрөө нэг IP-ээс ирэх бүртгэлийн тоог хязгаарладаг (Authentication → Rate Limits). Ихсэх юм бол тэнд CAPTCHA (Cloudflare Turnstile) асааж болно, тэр үед код дээр нэмэлт өөрчлөлт хэрэгтэй.

## Нууц үг сэргээх

Нэвтрэх хуудсанд «Нууц үгээ мартсан уу?» холбоос үргэлж харагдана (бүртгэл хаалттай үед ч). Хэрэглэгч имэйлээ оруулахад Supabase **Reset Password** имэйл илгээнэ, холбоос нь `https://qrmanager.munkhly.com/reset-password` хуудсыг нээж шинэ нууц үг тохируулна.

- Redirect URLs-д `https://qrmanager.munkhly.com/**` байгаа бол нэмэлт тохиргоо хэрэггүй.
- **Authentication → Emails → Templates → Reset Password** доторх холбоос `{{ .ConfirmationURL }}` хэвээр байх ёстой.
- Ирсэн холбоосыг нэг удаа ашиглана, хугацаа нь Supabase-ийн тохиргоогоор (өгөгдмөл 1 цаг) дуусна.

## Google

1. [Google Cloud Console](https://console.cloud.google.com/) → шинэ төсөл → **APIs & Services → OAuth consent screen**: External, апп нэр, дэмжлэгийн имэйл, хамрах хүрээ нь `email`, `profile`, `openid` л. **Publish app** (In production) болгоно. Эдгээр энгийн хүрээнд Google-ийн баталгаажуулалт шаардлагагүй.
2. **Credentials → Create credentials → OAuth client ID → Web application.** Authorized redirect URI: `https://<таны-төсөл>.supabase.co/auth/v1/callback` (Supabase-ийн Google provider хуудсанд яг энэ хаяг бичигдсэн байдаг).
3. Гарсан Client ID, Client secret-ийг Supabase → Authentication → Providers → **Google**-д оруулж асаана.

## Facebook

1. [Meta for Developers](https://developers.facebook.com/) → **Create App** → «Authenticate and request data from users with Facebook Login».
2. **Facebook Login → Settings → Valid OAuth Redirect URIs:** `https://<таны-төсөл>.supabase.co/auth/v1/callback`.
3. **App settings → Basic:** Privacy Policy URL болон User data deletion (заавар эсвэл URL) бөглөнө, App ID, App Secret-ийг Supabase → Providers → **Facebook**-д оруулж асаана.
4. Аппаа **Live** горимд шилжүүлнэ. `email`, `public_profile` хоёр энгийн эрх тул **App Review хийх шаардлагагүй**, гэхдээ Live болгохын тулд нууцлалын бодлогын хуудас заавал хэрэгтэй. Development горимд зөвхөн аппын админ/тестерүүд нэвтэрнэ.

Анхаар: Facebook бүртгэлд имэйл баталгаажаагүй эсвэл байхгүй байж болно. Тийм үед тухайн хүн тусдаа шинэ бүртгэл болж үүснэ.

## Товч харагдах дүрэм

Google, Facebook товч нь Supabase-д тухайн provider асаалттай, мөн «Хэн ч бүртгүүлж болно» асаалттай үед л гарна. Нэгийг нь тохируулаагүй бол тэр товч гарахгүй.
