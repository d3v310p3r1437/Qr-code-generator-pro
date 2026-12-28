# Cloudflare Workers руу шилжих

Vercel Hobby багцын нөхцөлийн 4-р зүйл арилжааны хэрэглээг хориглодог. Cloudflare Workers-ийн үнэгүй
багц ийм хориггүй тул төлбөр авч эхлэхээс өмнө сайтыг энд шилжүүлнэ. Код хоёр газар зэрэг ажиллана:
Vercel `vercel.json` + `api/server.ts`-ийг, Cloudflare `wrangler.jsonc` + `worker/index.ts`-ийг уншина.

## Юу хаана ажиллах вэ

| Хэсэг | Cloudflare дээр |
| --- | --- |
| React SPA (`dist/`) | Workers Static Assets. Үнэгүй, хязгааргүй, өдрийн 100,000 хүсэлтэд тоологдохгүй. Header-үүд `public/_headers`-д |
| `/api/*`, `/r/*` | Worker (`worker/index.ts`) → Express апп (`server/app.ts`), өөрчлөлтгүй |
| Өдөр бүрийн цэвэрлэгээ | Cron Trigger, 19:00 UTC = 03:00 Улаанбаатар |
| Нууц үгтэй QR | Postgres-ийн pgcrypto (`0013_password_rpc.sql`). Workers-ийн 10 ms CPU хязгаарт bcrypt багтдаггүй |
| IP, улс, хот | Cloudflare-ийн өөрийн хэмжилтээс (`worker/edge.ts`), хэрэглэгчийн илгээсэн header-ийг үл тооно |
| Worker-ийн байршил | Supabase-тэй нэг бүс (AWS ap-southeast-2, Сидней), Vercel-ийн syd1-тэй адил. Статик файлууд хэрэглэгчид хамгийн ойр дата төвөөс |

Үнэгүй багцын хязгаар: өдөрт 100,000 API/скан хүсэлт (00:00 UTC = 08:00 Улаанбаатарт шинэчлэгдэнэ),
хүсэлт бүрт 10 ms CPU. Хязгаар хэтэрвэл Cloudflare 1027 алдаа өгч, скан ажиллахгүй. Тэр үед
Workers Paid ($5/сар, сард 10 сая хүсэлт) хангалттай.

## Таны хийх алхам

1. **0013 migration:** Supabase → SQL Editor-т `supabase/migrations/0013_password_rpc.sql`-ийг ажиллуулна.
   Хуучин сервер ч үүнтэй ажилладаг, мөн сервер функц байхгүй үед JavaScript bcrypt руу буцдаг тул
   дараалал чухал биш. Гэхдээ Cloudflare руу урсгал шилжүүлэхээс өмнө заавал ажиллуулна.
2. **Cloudflare данс:** <https://dash.cloudflare.com> дээр бүртгүүлж, Workers & Pages хэсэгт
   workers.dev дэд домэйнээ сонгоно (жишээ нь `tany-ner`).
3. **API token:** My Profile → API Tokens → Create Token → «Edit Cloudflare Workers» загвар.
   Account ID-г Workers & Pages хуудасны баруун талаас хуулна.
4. **GitHub тохиргоо:** репо → Settings → Secrets and variables → Actions.
   - Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
   - Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Vercel дээрхтэй ижил, нийтэд ил утгууд).
     `CLOUDFLARE_APP_URL` хоосон байж болно (тэгвэл апп өөрийн хаягаа ашиглана).
5. **Анхны deploy:** GitHub «Run workflow» товчийг зөвхөн main салбарт байгаа workflow-д харуулдаг.
   Хоёр замын нэгийг сонгоно:
   - PR-ийг merge хийгээд Actions → «Cloudflare Workers» → Run workflow. Merge нь Vercel дээрх
     сайтыг өөрчлөхгүй, token байхгүй бол юу ч deploy хийгдэхгүй. Token-ыг тавьсны дараа main руу
     орох push бүр Cloudflare руу автоматаар deploy хийнэ.
   - Эсвэл өөрийн компьютер дээр салбараа татаад `npm ci`, `npx vite build`,
     `npx wrangler@4.177.0 login`, `npx wrangler@4.177.0 deploy` (Supabase-ийн `VITE_` утгууд `.env`-д байх ёстой).

   Worker `https://qr-code-generator-pro.<дэд-домэйн>.workers.dev` хаягаар үүснэ.
6. **Нууц утгууд:** Cloudflare → Workers & Pages → qr-code-generator-pro → Settings → Variables and
   Secrets. Бүгдийг **Secret** төрлөөр нэмнэ:
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - `APP_URL`: туршилтын үед workers.dev хаяг, шилжсэний дараа үндсэн домэйн
   - `QR_UNLOCK_SECRET`, `IP_HASH_SALT`, `CRON_SECRET`: Vercel дээрхтэй **ижил** утга. `IP_HASH_SALT`
     өөр бол давтан скан болон «Нэг төхөөрөмж нэг удаа» тоолол алдагдана
   - `SCAN_LOG_RETENTION_DAYS`, `GEMINI_API_KEY`, `GEMINI_MODEL`: Vercel дээр байгаа бол
   Secret хадгалахад worker шууд шинэ утгаа авна, дахин deploy хэрэггүй.
7. **Турших (workers.dev):** `/api/ping?db=1` (db_ms нь DB хүртэлх хугацаа, Сиднейд байрласан үед Vercel-ийнхтэй ойролцоо байх ёстой; хариуны `cf-placement` header `remote-SYD` гэж харуулна), нэвтрэх, QR үүсгэх, засах,
   скан хийх, нууц үгтэй QR нээх, файл ба зурагтай QR. Туршилтын хаяг дээр үүсгэсэн QR нь
   workers.dev холбоостой тул **хэвлэхгүй**, туршсаны дараа устгана.
8. **Шилжих:** өөрийн домэйны DNS Cloudflare-д байх ёстой. Worker → Settings → Domains & Routes →
   Add → Custom domain. Дараа нь `APP_URL`-ийг үндсэн домэйнээр солино. Хэвлэсэн QR-ууд тэр домэйныг
   заадаг тул өөрчлөлтгүй ажиллана.
9. **Буцах зам:** Vercel-ийг 1–2 долоо хоног хэвээр үлдээнэ. Асуудал гарвал домэйныг Vercel руу буцаана.
   Хоёулаа ажиллаж байх хооронд өдрийн цэвэрлэгээ хоёр удаа ажиллах нь хор хөнөөлгүй.

## Орон нутагт турших

```
npx vite build
npx wrangler@4.177.0 dev --test-scheduled
```

Нууц утгуудыг `.dev.vars` файлд (`.env`-тэй ижил хэлбэр, git-д орохгүй) бичнэ.
