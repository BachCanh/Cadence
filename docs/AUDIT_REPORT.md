# Cadence — Review, Test & Deep Audit

Ngày lập báo cáo: 2026-12-05T00:00:05+07:00 (Asia/Saigon). Bắt đầu baseline lúc 23:33 ngày 04/12/2026.

## 1. Tổng quan & phán quyết

**NO-GO cho việc dùng chính thức hằng ngày với dữ liệu quan trọng và đồng bộ đa thiết bị.** Các thao tác cơ bản hoạt động, nhưng audit tái hiện được mất ý định đồng bộ, khôi phục dữ liệu không nhất quán, lỗi cô lập tài khoản và sai thời gian Pomodoro khi tab ngủ. Import JSON sai cấu trúc còn làm ứng dụng trắng trang bền vững sau reload.

Phát hiện: **0 P0 (Blocker), 11 P1 (High), 13 P2 (Medium), 2 P3 (Low)**. Không suy từ “build xanh” thành đủ điều kiện sử dụng ổn định.

### Phạm vi, nguyên tắc và giới hạn bằng chứng

- Đã đối chiếu AGENTS.md, ưu tiên Patch v1.1 trên các chi tiết v1.0 lỗi thời; đọc mã sản phẩm trong src/, migration, public/ và các cấu hình được yêu cầu. Không mở/đọc/chấm lỗi v0/.
- Không sửa code sản phẩm, package.json hoặc package-lock.json gốc. `git diff --exit-code -- src supabase public index.html vite.config.ts vercel.json tsconfig.json package.json package-lock.json` trả 0. Kiểm tra 73 file được bảo vệ với HEAD, chuẩn hóa CRLF/LF, đều không đổi; có SHA256 trong `product-integrity.json`.
- Browser thật: Playwright 1.65.2, Chromium headless; Desktop1440×900, Mobile390×844 có isMobile/hasTouch; timezone Asia/Ho_Chi_Minh. Preview phục vụ build production tại localhost:4173. Chỉ dùng dữ liệu tổng hợp trong browser context riêng, đóng sau test.
- Không có Supabase env được cấu hình trong bản preview. Không thực hiện OAuth/Email login hay Realtime tới tài khoản/cloud thật. Các nhận định auth gồm kiểm tra tĩnh; sync dùng repository thật + fake-indexeddb + SyncClientLike có kiểm soát. Migration chạy thật trên PostgreSQL19 WASM/PGlite0.6.1 với fixture auth.uid()/authenticated role, **không phải Supabase/PostgREST production**.
- Các test audit tên `BUG: ...` là **characterization/reproduction**: assertion thành công nghĩa là đã chứng minh hành vi lỗi, không phải nghiệp vụ đã đạt. 29 probe gồm 11 kiểm tra hành vi đúng, 17 probe tái hiện lỗi và 1 thử nghiệm cutoff/JSON lớn.
- Không đổi UI/design. Fix Plan chỉ là đề xuất, chưa thực hiện.

## 2. Bảng kết quả thực thi

### Phase 0 — Typecheck

`npm run typecheck`: **Pass**, exit0, 2.4718013s. Chạy `tsc --noEmit` với strict/noUnusedLocals/noUnusedParameters. Toàn bộ output: `_audit_e2e/logs/typecheck.log`; thời gian: `typecheck-meta.txt`.

### Phase 0 — Vitest baseline

`npm test`: **Pass**, exit0, 8.5081363s wall; Vitest duration6.42s; **11 file, 38/38 test**. Không có warning/error trong output baseline. Log: `test.log`, `test-meta.txt`.

### Phase 0 — Build production

`npm run build`: **Pass với warning**, exit0, 8.5914957s wall; Vite transform3210 modules, built1.92s; PWA generateSW17 entries/1437.53KiB. Warning nguyên văn:

```text
(!) Some chunks are larger than 500 kB after minification.
```

Toàn bộ output gồm hướng dẫn của Vite: `build.log`; thời gian: `build-meta.txt`.

| Chunk | Bytes | gzip theo build |
|---|---:|---:|
| index-BfQ-AJ6R.js | 764136 | 222.71kB |
| AnalyticsView-BuDPhl-r.js | 481268 | 134.96kB |
| SettingsView-CmmIu2Bk.js | 36824 | 8.83kB |
| HistoryView-CtrD8mn-.js | 9618 | 2.87kB |
| startOfMonth-Jzsq3gqk.js | 617 | 0.37kB |
| index-CBAC1lCi.css | 39910 | 7.74kB |

### Phase 0 — Build artifacts & PWA

Đủ dist/sw.js, registerSW.js, manifest.webmanifest, favicon.svg, pwa-192x192.png, pwa-512x512.png. registerSW/manifest/favicon/các icon đều nằm trong precache. sw.js là bộ điều khiển cache, không tự precache chính nó; đây là hành vi hợp lệ. Mọi entry precache trỏ tới file tồn tại; revision MD5 được kiểm tra khớp. JS/CSS mang content hash dùng revision=null đúng dạng build. Có17 entries, trong đó icon bị liệt kê trùng bởi glob và manifest; không gán đó là lỗi chức năng. PNG đúng192×192/512×512; apple icon180×180, maskable512×512. Chi tiết: `artifacts.json`.

### Phase 0 — Static health & secrets

Không tìm thấy FlowDay, Pro Plan, Minh Tran, dữ liệu mock trong mã sản phẩm; không có `: any`, `as any`, @ts-ignore, @ts-expect-error, console.log. Một eslint-disable có chủ ý tại useAppBootstrap.ts:51 (dependency effect); không tự chấm là lỗi. Không thấy service_role/sb_secret/hardcoded credential. VITE_SUPABASE_URL/ANON_KEY chỉ đọc từ env; URL tĩnh ngoài SVG namespace là Google Fonts.

Compiler chặn unused locals/parameters. Quét identifier toàn src cho thấy năm exported helper chưa được tham chiếu: sessionRepo.listSessionsByDate:32, getActiveSessionForTask:46; settingsRepo.getUserSettings:10, getOrCreateUserSettings:17; tagRepo.updateTag:56. Đây là danh sách candidate, không kết luận toàn bộ là dead API cần xóa. updateTag liên quan thiếu luồng sửa tag F23. Log: `static-scan.txt`, `unused-export-candidates.json`.

### Phase 1–4 — Kiểm thử bổ sung

| Kiểm tra | Kết quả thực thi | Ý nghĩa |
|---|---|---|
| Vitest audit với config riêng | 29/29 assertion chạy thành công | Có17 probe chứng minh lỗi, không phải29 nghiệp vụ đều đạt |
| Migration SQL/PGlite | Chạy thành công | 24 policies; isolation CRUD đạt, constraints thiếu được tái hiện |
| Browser malformed JSON | Fail invariant | pageerror + body rỗng sau reload |
| Browser Pomodoro break | Fail invariant | 7 toast trùng; complete khi còn00:59 |
| Browser runtime profiling | Có vấn đề hiệu năng | Idle6 commits/3.3s; Analytics203 commits/3.3s sau warm-up |
| Browser setting boundaries | Clamp cơ bản đạt; số cực lớn fail | Work âm→1, short0→1, stretch âm→1, duration99→10, alert âm→5; Work1e42 vẫn được lưu |
| Scheduled notification | Fail dedupe qua reload | Cùng task08:00 báo lại sau reload |
| JSON lớn | Đã chạy | 8249045 ký tự,10000 record không đủ schema vẫn được nhận; validation11.13ms trong lần đo này, không suy ra giới hạn thiết bị mobile |

Log tương ứng: `engine-audit.log`, `engine-results.json`, `sql-run.log`, `sql-results.json`, `adversarial-results.json`, `runtime-results.json`, `supplement-results.json`.

### Phase 5 — Playwright production, 10 nhóm bắt buộc

Các nhóm được chạy trong context sạch, các step có assertion riêng; failure không làm bỏ các nhóm tiếp theo. Thu thập console.error/warning, pageerror, requestfailed, HTTP>=400 và trace/screenshot. Normal flow không có pageerror, không có HTTP>=400; offline có lỗi Google Fonts như F22. Những lần chạy đầu có lỗi selector/harness đã được sửa và chạy lại, không báo thành lỗi sản phẩm (Notes cần blur, tên nút Thêm Tag, badge dùng OT, tooltip Guest trên mobile, toast tạm che vị trí hit-test, chờ theme được áp dụng bất đồng bộ). Nhóm8 Desktop được chạy lại riêng và đạt2/2 step; raw full-run trước retest được giữ trong e2e-results-full-final-before-retest.json, kết quả hiệu lực tổng hợp là62 Pass/4 Fail/1 Skipped trên67 step.

| Nhóm | Desktop | Mobile | Phạm vi/kết quả |
|---|---|---|---|
| 1 Bootstrap/Guest | Pass | Pass | Title Cadence, seed5 tag,0 task,0 console/pageerror; mobile hiển thị Local và full Guest status trong tooltip, sidebar chỉ Desktop |
| 2 Quick Add/parser | **Fail** | **Fail** | 5 câu VI/EN, duration/time/deadline, Enter, preset15/30/1h và bỏ duration đạt; tag chip unknown+known lỗi F19 |
| 3 Parallel/Drawer/Subtask/Logs | Pass | Pass | 2 timer tăng bằng thời gian thật,2 mode; notes/high/2tags/deadline; tick2 subtask không complete cha; invalid range/add900s/edit1200s/delete/reload |
| 4 Focus/Target/Overtime | Pass | Pass | Full viewport overlay có clock/checklist, Esc; target6s đóng chính xác, toast Overtime, status/is_overtime đúng, không complete lần2; bug sleep ở probe F11 |
| 5 Stretch3 trạng thái | Pass | Pass | Settings1m/1m+2checklist, Snooze/QuickDone, pause2, countdown chỉ nút phụ, reload, tua61s→Ready, resume đúng2; lỗi reset/race ở probe riêng |
| 6 DnD/shortcuts | Pass | Skipped | Đúng phạm vi Desktop: mouse drag thật lưu qua reload; N,/ ,arrows,Space,F,Esc; input không bắt nhầm n/f/space. Mobile touch layout ở nhóm10 |
| 7 History/Analytics | Pass | Pass | Calendar/Grouped mở drawer; Day/Week/Month không NaN/Infinity;3 chart có kích thước>0;84 ô heatmap vuông; adherence rỗng0/0 |
| 8 Settings/backup/theme | Pass happy path; **Fail robustness** | Pass happy path; **Fail robustness** | Tạo tag/weekly chọn thứ, theme lưu reload, download CSV BOM/tiếng Việt, JSON syntax lỗi không hỏng dữ liệu, valid Merge/Replace local đạt; malformed record gây crash F01 (supplement Desktop), cloud Replace lỗi F06 |
| 9 Offline PWA | **Fail tiêu chí zero network errors** | **Fail tiêu chí zero network errors** | SW/cache shell+lazy routes, tạo task/run/pause/reload offline, Offline badge/Mic tooltip/online restore đều đạt; font request thất bại F22 |
| 10 Responsive/overflow | Pass | Pass |10 task/2timer,4tab+drawer/focus/stretch; scrollWidth<=innerWidth+1; task cuối hit-test và click được sau đóng toast tạm; controls nghỉ bấm được |

Kích thước thực đo: Desktop3 chart320.875×154,160.4375×154,320.875×140; Mobile332×154,332×140,332×140. Heatmap Desktop12.25×12.25, Mobile10.5×10.5 (84ô mỗi viewport). Timer dùng class tabnums với computed font-variant-numeric=tabular-nums.

Kết quả assertion chi tiết cuối cùng được liệt kê ở phụ lục; nhóm8 có thử robustness riêng ngoài happy-path runner. Không đánh dấu Pass các luồng OAuth/Realtime thật chưa chạy.

## 3. Phát hiện theo mức độ

### P0 (Blocker)

Không phát hiện P0 có đủ bằng chứng trong phạm vi thực thi. Điều này không hạ mức nghiêm trọng của các lỗi P1 dưới đây.

### P1 (High)

#### F01 — P1 (High): Import JSON chấp nhận task sai cấu trúc, làm trắng ứng dụng sau reload

- **Vị trí:** `src/engines/backupEngine.ts:234` — `data: parsed as unknown as CadenceBackupPayload,`; `src/features/today/TaskCard.tsx:85`
- **Mô tả & bằng chứng:** Probe `BUG: validation accepts incomplete records` trả `valid:true` cho `settings:{pomo_work_min:-1}`, `exported_at:"not-a-date"`, `tasks:[{id:"bad",subtasks:42}]`. Playwright nhập task đầy đủ nhưng `subtasks:42`, xác nhận Merge rồi reload: `pageerror="e.subtasks.filter is not a function"`, `body=""`. Xem `adversarial-results.json`, ảnh `malformed-import-blank.png`.
- **Tác động thực tế:** Backup lỗi có thể ghi hỏng IndexedDB bền vững; reload vẫn trắng, không còn UI để khôi phục.
- **Nguyên nhân gốc:** Validator chỉ kiểm tra object/array cấp ngoài, ép kiểu thay vì kiểm tra từng bản ghi. Import không kiểm tra enum, ngày, số, cấu trúc checklist/subtask hoặc tham chiếu.
- **Hướng sửa:** Validate đầy đủ mọi record trước transaction; kiểm tra giới hạn và tham chiếu, trả lỗi có đường dẫn trường. Reject toàn bộ payload sai; thêm error boundary để còn đường khôi phục.

#### F02 — P1 (High): ACK của flush xóa cả entry mới được cập nhật khi request đang gửi

- **Vị trí:** `src/sync/syncEngine.ts:198` — `await database.sync_outbox.delete(item.id);`; `src/db/repositories/outbox.ts:44`
- **Mô tả & bằng chứng:** Probe `BUG: in-flight flush loses concurrent update entry`: tạo task, bắt đầu flush; trong callback upsert sửa title/timestamp mới hơn. Local giữ title mới nhưng `sync_outbox.count()=0` khi request cũ hoàn tất.
- **Tác động thực tế:** Sửa đổi vừa nhập mất hàng đợi và có thể chỉ ở một thiết bị đến lần full reconcile sau.
- **Nguyên nhân gốc:** Outbox gộp theo cùng ID; ACK xóa theo ID vô điều kiện, không so revision/timestamp đã gửi. Nhánh debounce của AuthSyncContext gọi flush trực tiếp nên khóa syncAll không bao hết.
- **Hướng sửa:** ACK trong transaction chỉ xóa khi operation và revision hiện tại khớp snapshot đã gửi; giữ entry mới. Dùng một worker/lock chung cho mọi đường flush, kèm bảo vệ giữa tab.

#### F03 — P1 (High): Xóa mềm cục bộ biến thành DELETE cloud, mất tombstone và có thể hồi sinh dữ liệu

- **Vị trí:** `src/sync/syncEngine.ts:161` — `if (item.operation === 'delete') {`; `src/sync/syncEngine.ts:131`
- **Mô tả & bằng chứng:** flush gọi `.delete().eq(pk,id)`; probe xác nhận DELETE cho task và time_session. Thiết bị offline còn bản cũ không nhận được tombstone qua pull; upsert lại bản cũ được SQL chấp nhận. Probe `deletes are hard remote deletes...` và `soft-deleted sessions...` tái hiện nhánh này.
- **Tác động thực tế:** Task/tag/rule/session đã xóa xuất hiện lại hoặc thiết bị offline giữ dữ liệu đã xóa vô hạn; vi phạm LWW xóa mềm.
- **Nguyên nhân gốc:** Remote bị hard-delete; pull chỉ đọc hàng đang tồn tại. Realtime DELETE không thay thế tombstone cho thiết bị vắng mặt.
- **Hướng sửa:** Đẩy bản ghi có deleted_at/updated_at như upsert; merge tombstone bằng LWW. Chỉ purge vật lý sau chính sách lưu giữ và xác nhận đồng bộ.

#### F04 — P1 (High): LWW chỉ áp dụng lúc pull; push cũ vẫn ghi đè bản mới trên server

- **Vị trí:** `src/sync/syncEngine.ts:188` — `.upsert(record, { onConflict });`; `src/contexts/AuthSyncContext.tsx:238`
- **Mô tả & bằng chứng:** Probe `older push blindly overwrites newer server record`: server updated+100 bị local updated+0 ghi đè. SQL thật trong PGlite cũng chấp nhận `ON CONFLICT(id) DO UPDATE` timestamp 02:00 đè 03:00; `sql-results.json` ghi `Older upsert overwrites newer SQL timestamp: confirmed`.
- **Tác động thực tế:** Hai thiết bị có thể làm mất thay đổi mới dù timestamp UTC ISO có sẵn.
- **Nguyên nhân gốc:** Upsert không có điều kiện phiên bản; migration không có trigger/RPC bảo vệ LWW. Pull trước push vẫn có cửa sổ cạnh tranh; debounce thậm chí push không pull.
- **Hướng sửa:** Thực thi so updated_at nguyên tử trên PostgreSQL bằng RPC/trigger/upsert có điều kiện; trả bản thắng cho client. Định nghĩa tie-break khi timestamp bằng nhau.

#### F05 — P1 (High): Watermark ở cuối pull bỏ lọt cập nhật đến trong lúc đọc các bảng

- **Vị trí:** `src/sync/syncEngine.ts:251` — `setLastSyncedAt(userId, new Date().toISOString());`
- **Mô tả & bằng chứng:** Probe `incremental watermark skips update arriving after its table was read`: tasks đã đọc xong, remote task xuất hiện trước khi pull time_sessions kết thúc; lượt incremental kế tiếp vẫn `remote tasks=1 local=0` vì updated_at nhỏ hơn watermark cuối pull.
- **Tác động thực tế:** Dữ liệu hợp lệ bị bỏ qua đến một lần full sync; mất kết quả đồng bộ âm thầm nếu Realtime không nhận sự kiện đó.
- **Nguyên nhân gốc:** Cursor là đồng hồ client tại lúc kết thúc, không phải snapshot/cursor server đã đọc. Query cũng không phân trang.
- **Hướng sửa:** Dùng cursor server theo bảng, snapshot upper bound từ đầu lượt và keyset `(updated_at,pk)`; overlap an toàn và phân trang đủ. Không nâng cursor vượt các hàng đã áp dụng.

#### F06 — P1 (High): Import Replace không đồng bộ việc loại bỏ record cũ

- **Vị trí:** `src/engines/backupEngine.ts:263` — `if (mode === 'replace') {`; `src/engines/backupEngine.ts:268`
- **Mô tả & bằng chứng:** Tạo task authenticated, clear outbox mô phỏng đã sync; import backup rỗng bằng Replace: local tasks=0 và outbox=0. Không có thao tác xóa cho UUID cũ. Probe `replace does not queue removed cloud IDs`.
- **Tác động thực tế:** Cloud vẫn giữ record không có trong backup và pull sau đó đưa chúng trở lại; Replace không cho kết quả nhất quán đa thiết bị.
- **Nguyên nhân gốc:** Xóa vật lý các bảng local trước khi ghi backup, chỉ enqueue các record nằm trong backup; không diff tập UUID cũ. Các bảng runtime cũng nằm ngoài replace transaction.
- **Hướng sửa:** Diff dữ liệu cũ và backup, tạo tombstone cho phần bị loại, dùng revision mới khi restore để tránh bị bản cloud mới hơn ghi đè. Dọn runtime tham chiếu record bị bỏ và cập nhật outbox nguyên tử.

#### F07 — P1 (High): Hai thiết bị offline sinh recurring task khác UUID gây trùng local và lỗi unique kéo dài

- **Vị trí:** `src/engines/dayLifecycleEngine.ts:99` — `id: crypto.randomUUID(),`; `src/db/dexie.ts:34`; `src/sync/syncEngine.ts:185`
- **Mô tả & bằng chứng:** Probe `recurring two device UUID collision remains queued` áp dụng UUID khác cùng `(user,rule,date)` → local có 2 task; flush gặp `23505 idx_tasks_unique_recurring_per_day` và giữ entry không có nhánh hòa giải. PGlite xác nhận partial unique index thực sự từ chối bản thứ hai.
- **Tác động thực tế:** Task ngày bị trùng và sync liên tục báo lỗi; session có thể gắn với UUID thua chưa tồn tại trên cloud.
- **Nguyên nhân gốc:** Generator chỉ chống trùng trong một IndexedDB transaction; index local không unique; upsert dùng PK UUID, không xử lý logical identity và remap quan hệ.
- **Hướng sửa:** Dùng ID ổn định từ identity hoặc cơ chế canonical task ở server; merge khi gặp conflict và remap session/carried references/outbox trong transaction. Giữ nguyên lịch sử làm việc của cả hai thiết bị.

#### F08 — P1 (High): Runtime giãn cơ/Pomodoro không được cô lập theo tài khoản

- **Vị trí:** `src/engines/stretchEngine.ts:46` — `const existing = await database.stretch_runtime_state.get('singleton');`; `src/engines/stretchEngine.ts:344`; `src/hooks/useRuntimeTicker.ts:97`
- **Mô tả & bằng chứng:** Probe `account B resumes account A paused tasks through singleton`: A nghỉ giãn cơ, gọi resume với B → resumedTaskIds chứa task của A và session mới vẫn user_id=A. Ticker của B/Guest còn đọc toàn bộ pomo_runtime_state và evaluate task không lọc owner.
- **Tác động thực tế:** Sau đổi account/Sign Out, có thể thấy modal của A, resume hoặc phát sự kiện timer của A trong phiên B/Guest.
- **Nguyên nhân gốc:** Singleton không mang user_id; resume không kiểm tra `task.user_id===userId`. Account cleanup chỉ gỡ listeners/channels, không cô lập runtime và selection đang mở.
- **Hướng sửa:** Scope runtime theo owner hoặc reset an toàn khi chuyển account; kiểm tra owner tại mỗi thao tác engine. Chỉ tick Pomo thuộc account hiện tại, reset drawer/focus/toast liên quan khi chuyển chủ sở hữu.

#### F09 — P1 (High): Nhánh DELETE của outbox không lọc chủ sở hữu

- **Vị trí:** `src/sync/syncEngine.ts:148` — `const allItems = await database.sync_outbox.toArray();`; `src/sync/syncEngine.ts:181`
- **Mô tả & bằng chứng:** Probe `foreign-account delete attempted from unscoped outbox`: queue chứa DELETE task B, flush(A) gửi DELETE UUID B và xóa entry B. Owner check chỉ nằm ở nhánh upsert. PGlite xác nhận DELETE record khác chủ trả 0 hàng; đây có thể là kết quả không lỗi.
- **Tác động thực tế:** Không vượt RLS để đọc/xóa dữ liệu B, nhưng có thể mất ý định xóa của B khi dùng chung trình duyệt.
- **Nguyên nhân gốc:** Outbox thiếu owner; DELETE không load tombstone/owner trước request, ACK coi 0 rows là thành công.
- **Hướng sửa:** Lưu owner trên outbox hoặc resolve owner từ tombstone; lọc account ở cả hai operation. Không ACK entry không thuộc lượt sync hiện tại.

#### F10 — P1 (High): Restore backup vào A có thể ghi đè UUID đang thuộc B trong cùng IndexedDB

- **Vị trí:** `src/engines/backupEngine.ts:291` — `const tasks = data.tasks.map((t) => ({ ...t, user_id: userId }));`; `src/engines/backupEngine.ts:297`
- **Mô tả & bằng chứng:** Probe `import Replace can overwrite another local account UUID`: task B tồn tại; A import backup có cùng UUID → record được bulkPut thành user_id=A. Task của B không còn ở phân vùng B.
- **Tác động thực tế:** Restore của một account làm thay đổi dữ liệu local của account khác; không phải cơ chế hợp nhất Guest đã được kiểm soát.
- **Nguyên nhân gốc:** PK toàn DB là UUID; payload đổi owner nhưng giữ PK và không kiểm tra owner hiện hữu. Nhánh Merge cũng lookup theo ID không scope owner.
- **Hướng sửa:** Phát hiện UUID khác owner và reject hoặc remap toàn bộ graph ID khi import sang account khác. Không cho bulkPut ghi lên record khác owner.

#### F11 — P1 (High): Tick trễ có thể ghi thời gian nghỉ Pomodoro thành thời gian làm và hoàn thành task sai

- **Vị trí:** `src/engines/timerEngine.ts:407` — `// 1. Auto-complete check (first time only — never when is_overtime === true)`; `src/engines/timerEngine.ts:456`
- **Mô tả & bằng chứng:** Probe `late tick prioritizes target over earlier Pomo boundary`: work=60s, target=120s, start t0, tick đầu ở t+130 → `target_reached`, logged=120s. Đúng ra work phải đóng ở +60 rồi nghỉ, không có 120s work.
- **Tác động thực tế:** Thống kê thời gian và trạng thái completed sai khi tab bị sleep/throttle; vi phạm invariant break không tính work.
- **Nguyên nhân gốc:** Target được xét trước biên Pomodoro sớm hơn; totalElapsed tính toàn bộ khoảng trễ từ started_at, chưa giới hạn bởi work_target_sec.
- **Hướng sửa:** Giải quyết biên sự kiện sớm nhất theo timestamp (target/work/cutoff), cap thời gian work tại biên Pomodoro trước khi xét completion; test wake-up sau nhiều biên.

### P2 (Medium)

#### F12 — P2 (Medium): Hết nghỉ Pomodoro phát lại toast/chuông mỗi tick

- **Vị trí:** `src/engines/timerEngine.ts:513` — `event: 'pomo_break_completed',`; `src/hooks/useRuntimeTicker.ts:150`
- **Mô tả & bằng chứng:** Hai lần evaluate liên tiếp sau hạn đều trả `pomo_break_completed`. Chromium thật, work1m/break1m và page.clock: ghi nhận 7 toast `Hết giờ nghỉ Pomodoro cho "Adversarial QA"` trong thời gian quan sát ngắn; ảnh `pomodoro-alert-loop.png`.
- **Tác động thực tế:** Spam notification/âm thanh và chồng toast cho tới khi người dùng xác nhận.
- **Nguyên nhân gốc:** Không có chuyển trạng thái/claim sự kiện hoặc cờ notified; runtime break vẫn quá hạn và được xử lý lại.
- **Hướng sửa:** Consume sự kiện hết nghỉ đúng một lần, lưu trạng thái ready/notified bền vững. Mọi đường thông báo phải idempotent, kể cả nhiều tab.

#### F13 — P2 (Medium): Cho phép “Hoàn tất nghỉ” từ đầu break và reset Stretch dù chưa nghỉ đủ

- **Vị trí:** `src/engines/timerEngine.ts:552` — `return { shouldResetStretch: wasBreak };`; `src/components/layout/ActiveTimersBar.tsx:159`
- **Mô tả & bằng chứng:** Playwright nhánh `early-pomodoro-complete`: card còn `00:59` của break1m nhưng nút Hoàn tất nghỉ bấm được và break biến mất. Engine chỉ kiểm tra phase, trả shouldResetStretch=true; hook lập tức gọi reset.
- **Tác động thực tế:** Người dùng có thể reset bộ đếm ngồi ngay sau work mà không hoàn tất Pomodoro break, khác với nhánh skip không reset.
- **Nguyên nhân gốc:** Không kiểm tra thời gian hiện tại so với phase_started_at+target ở engine hay disabled ở UI.
- **Hướng sửa:** Chỉ cho complete hợp lệ khi hết hạn, phân biệt skip/early exit với completed. Dùng timestamp trong engine làm nguồn xác thực.

#### F14 — P2 (Medium): Reset Stretch sau Pomodoro bị cộng ngược thời gian work trước reset ở tick kế

- **Vị trí:** `src/engines/stretchEngine.ts:206` — `status: state.status === 'resting' ? state.status : 'idle',`; `src/engines/stretchEngine.ts:127`
- **Mô tả & bằng chứng:** Probe `quick/reset Pomodoro anchor re-adds prior running time`: stopwatch khác đang chạy từ t0; reset tại +100 đặt accumulated=0, last_tick_at=null; tick+101 trả accumulated=101 thay vì 1.
- **Tác động thực tế:** Có timer song song thì nghỉ đủ Pomodoro không giữ được reset; có thể nhắc giãn cơ lại ngay.
- **Nguyên nhân gốc:** Anchor sau reset bị đưa về started_at của timer còn chạy từ trước reset.
- **Hướng sửa:** Lưu mốc reset/union anchor bằng thời điểm reset ngay cả khi còn timer khác; không suy ra anchor cũ sau một lần reset.

#### F15 — P2 (Medium): Stretch bị mất giây do floor từng delta rồi ghi đè anchor

- **Vị trí:** `src/engines/stretchEngine.ts:129` — `const deltaSec = Math.max(0, Math.floor((nowMs - anchorMs) / 1000));`
- **Mô tả & bằng chứng:** Probe `fractional ticker deltas discard time`: timer chạy 9 giây, evaluate mỗi 0.9s (10 lần) → accumulated_active_sec=0. Khoảng dư bị mất mỗi lượt; jitter quanh tick1s cũng tích lũy sai lệch.
- **Tác động thực tế:** Nhắc giãn cơ chậm hơn union time thật, lệ thuộc tần suất/jitter callback.
- **Nguyên nhân gốc:** Cộng số nguyên đã floor và cập nhật last_tick_at=nowIso, không giữ phần milliseconds dư.
- **Hướng sửa:** Lưu milliseconds hoặc mốc union interval cố định, chỉ floor lúc hiển thị; bảo toàn phần dư qua tick và qua reload.

#### F16 — P2 (Medium): Hai lượt tick giãn cơ đồng thời ghi hai log completed cho cùng break

- **Vị trí:** `src/engines/stretchEngine.ts:77` — `if (state.status === 'resting') {`; `src/engines/stretchEngine.ts:84`
- **Mô tả & bằng chứng:** Probe `concurrent stretch completion duplicates logs`: Promise.all hai evaluate tại +181 sau một break3m → stretch_logs có 2 record completed.
- **Tác động thực tế:** Nhiều tab làm sai Stretch Break Adherence và có thể báo chuông trùng; tác vụ start/resume cũng không claim runtime nguyên tử.
- **Nguyên nhân gốc:** Read runtime, insert log và update runtime nằm ở các transaction tách rời; tickingRef chỉ bảo vệ một instance hook.
- **Hướng sửa:** Claim/transition trong một IndexedDB transaction dùng break ID; unique/idempotent log theo break. Dùng khóa owner giữa tab cho start/resume.

#### F17 — P2 (Medium): CSV có BOM/escape đúng nhưng chưa chống formula injection

- **Vị trí:** `src/engines/backupEngine.ts:36` — `const str = String(value);`
- **Mô tả & bằng chứng:** Probe CSV tạo title `=1+1`, export giữ nguyên cell `,=1+1,`; output vẫn có BOM FEFF và escape quote/newline đúng. Các tiền tố +,-,@ cũng không có nhánh neutralize.
- **Tác động thực tế:** Nội dung task/notes không tin cậy có thể được spreadsheet hiểu như công thức khi mở CSV.
- **Nguyên nhân gốc:** CSV escaping chỉ xử lý quote/comma/newline, không xử lý spreadsheet formula prefixes.
- **Hướng sửa:** Neutralize ô text bắt đầu bằng ký tự công thức (kể cả whitespace/control prefix), giữ số thật theo kiểu dữ liệu; thêm test mở/import bằng spreadsheet tương ứng.

#### F18 — P2 (Medium): SQL chưa bảo vệ quan hệ và các miền giá trị nghiệp vụ

- **Vị trí:** `supabase/migrations/0001_initial_schema.sql:86` — `task_id uuid NOT NULL,`; `supabase/migrations/0001_initial_schema.sql:92`; `supabase/migrations/0001_initial_schema.sql:8`
- **Mô tả & bằng chứng:** Thực thi migration nguyên bản trong PostgreSQL WASM: nhận time_session trỏ task UUID không tồn tại; nhận session của B trỏ task A; nhận tag_ids/recurring_rule_id bất kỳ; nhận pomo_state `{phase:"short_break",cycle:1}`, duration_sec=-20 và setting âm/0. `sql-results.json`: các trường Accepted=true.
- **Tác động thực tế:** RLS bảo vệ ownership hàng, nhưng dữ liệu tham chiếu sai và metadata vi phạm Patch v1.1 vẫn được lưu nếu request đến trực tiếp hoặc qua backup lỗi. Không chứng minh có rò rỉ dữ liệu B→A.
- **Nguyên nhân gốc:** task_id và các UUID liên quan không có FK/owner validation; JSONB không có CHECK cấu trúc; các số chỉ dùng int không CHECK phạm vi.
- **Hướng sửa:** Bổ sung CHECK giá trị, JSON metadata đúng hai field, quan hệ/ownership được kiểm tra trong batch sync hoặc constraint phù hợp thứ tự offline. UUID array tag cần validation riêng; không đánh đổi toàn vẹn chỉ để tránh thứ tự insert.

#### F19 — P2 (Medium): Gỡ chip tag đã biết vẫn lưu tag đó nếu phía trước có tag chưa biết

- **Vị trí:** `src/features/today/SmartQuickAdd.tsx:82` — `(_, idx) => !dismissedTags.has(parsed.matched_tag_names[idx] ?? ''),`
- **Mô tả & bằng chứng:** Desktop và Mobile đều Fail: nhập `tag-chip #Unknown #Study`, bấm × của Study, Enter → task vẫn có một tag_id của Study. Trong JSON kết quả có assertion `1 !== 0`.
- **Tác động thực tế:** UI preview và task thực tế không khớp; tag đã gỡ vẫn gắn và ảnh hưởng filter/thống kê.
- **Nguyên nhân gốc:** matched_tag_names chứa cả unknown nhưng tag_ids chỉ chứa known; code ghép hai mảng bằng cùng index.
- **Hướng sửa:** Trả token tag có id nullable và tên đi cùng nhau, lọc dismissed theo token/ID ổn định. Không liên kết hai danh sách khác độ dài bằng index.

#### F20 — P2 (Medium): Ticker làm cập nhật rộng cả cây; chart data mới mỗi giây gây animation lặp

- **Vị trí:** `src/hooks/useRuntimeTicker.ts:84` — `setNowMs(now);`; `src/App.tsx:85`; `src/features/analytics/AnalyticsView.tsx:87`
- **Mô tả & bằng chứng:** Hook commit của React trên production: 10 task tĩnh, không timer → 6 root commits trong 3.3s, các sample đánh dấu đủ 10 TaskCard nodes. Analytics sau warm-up5s vẫn 203 root commits trong 3.3s (bao gồm nội bộ Recharts animation). Log `runtime-results.json`. Nguồn cho thấy App giữ nowMs, Today map TaskCard với callback mới, chart arrays map lại mỗi render.
- **Tác động thực tế:** Tốn render/animation ngay lúc không làm việc, tăng công việc trên mobile. Không đo nhiệt độ hay lượng pin, không khẳng định mọi commit là một lần computeAnalytics.
- **Nguyên nhân gốc:** State ticker ở App; Stretch ghi state mỗi tick gây liveQuery update thêm. Chart data identities không ổn định nên animation có thể bị khởi động lại. computeAnalytics chỉ định kỳ15s, nhưng mỗi lần đọc toàn bộ dữ liệu của user ở bốn bảng.
- **Hướng sửa:** Đưa clock về các thành phần thật sự cần giây; memo props/callback và chart datasets theo analytics snapshot; tránh ghi runtime khi không đổi đáng kể; dùng query range/index cho phần theo kỳ, tách dữ liệu all-time cần cho streak.

#### F21 — P2 (Medium): Settings cho lưu số vượt xa miền int của PostgreSQL

- **Vị trí:** `src/features/settings/SettingsView.tsx:566` — `[key]: Math.max(1, Number(e.target.value) || 1),`; `src/db/repositories/settingsRepo.ts:60`
- **Mô tả & bằng chứng:** Chromium nhập Work(min) chuỗi 42 chữ số 9 → IndexedDB lưu `pomo_work_min=1e+42` (`runtime-results.json`). SQL cột này là int; giá trị không thể đồng bộ vào miền số nguyên đó. Các input Work/Short/Long/Cycles và alert chỉ có chặn dưới.
- **Tác động thực tế:** Settings làm sync thất bại hoặc tạo thời lượng không thực tế; các giá trị lớn vẫn hợp lệ ở UI.
- **Nguyên nhân gốc:** Không dùng Number.isFinite/safeInteger, không giới hạn trên và repository nhận patch bất kỳ. Một số control khác có clamp đúng nhưng không bảo vệ đường import.
- **Hướng sửa:** Một validator dùng chung ở UI/repository/import và CHECK SQL; quy định phạm vi hợp lý, integer/finite, giới hạn độ dài đầu vào. Báo lỗi rõ ràng thay vì lưu số ngoài schema.

#### F22 — P2 (Medium): Cold offline reload vẫn gọi Google Fonts và sinh lỗi mạng

- **Vị trí:** `index.html:22` — `href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"`; `vite.config.ts:52`
- **Mô tả & bằng chứng:** Fresh context đã chờ SW ready/controller rồi setOffline(true), reload hai lần: mỗi viewport ghi 2 requestfailed đến fonts.googleapis.com và 2 console.error (lượt Desktop cuối còn có2 font woff2 bị abort khi chuyển trạng thái/reload) `net::ERR_FAILED`. App và lazy routes vẫn tải từ cache, task/timer vẫn bền vững.
- **Tác động thực tế:** Không đạt tiêu chí E2E zero network errors và precache font; font fallback có thể khác lần online.
- **Nguyên nhân gốc:** Stylesheet/font ngoài origin không có trong precache. Lượt load online đầu diễn ra trước SW điều khiển nên runtime CacheFirst chưa bảo đảm cache font.
- **Hướng sửa:** Đóng gói font nội bộ được phép sử dụng và precache cùng app, hoặc dùng system font. Kiểm tra bằng cold context → ready → offline ngay, không dựa HTTP cache đã ấm.

#### F23 — P2 (Medium): Settings chưa có thao tác sửa tên/màu tag hiện có

- **Vị trí:** `src/features/settings/SettingsView.tsx:868`; `src/db/repositories/tagRepo.ts:56`
- **Mô tả & bằng chứng:** Trong section Tags, mỗi tag hiện có chỉ có màu/tên hiển thị và nút Delete; các input name/color phía dưới chỉ tạo tag mới. Quét toàn src: updateTag chỉ xuất hiện ở khai báo (`unused-export-candidates.json`). Tạo AuditTag ở nhóm8 không cung cấp đường sửa tag vừa tạo.
- **Tác động thực tế:** Thiếu thao tác sửa tag và màu được spec §4.2 yêu cầu; phải xóa/tạo lại và mất liên kết tag cũ nếu người dùng tự workaround.
- **Nguyên nhân gốc:** Repository updateTag tồn tại nhưng chưa được nối vào UI.
- **Hướng sửa:** Khi có lệnh sửa sau audit, bổ sung luồng edit tối thiểu theo design được duyệt; giữ UUID để bảo toàn gắn tag và đồng bộ.

#### F24 — P2 (Medium): Scheduled alert lặp lại sau reload cho cùng task/giờ

- **Vị trí:** `src/hooks/useRuntimeTicker.ts:47` — `const notifiedScheduledRef = useRef<{ date: string; ids: Set<string> }>({`; `src/hooks/useRuntimeTicker.ts:182`
- **Mô tả & bằng chứng:** Supplement Playwright trên Mobile tạo `Scheduled QA lúc 08:00`, thấy toast; reload cùng ngày, toast `Đến giờ dự kiến (08:00): "Scheduled QA"` lại xuất hiện. `supplement-results.json` xác nhận scheduledAlertRepeatsAfterReload=true.
- **Tác động thực tế:** Mỗi reload/tab có thể báo lại lịch hẹn đã báo; không giữ bất biến một sự kiện cho cùng scheduled_time.
- **Nguyên nhân gốc:** Dedupe chỉ trong useRef theo task_id của một mount, không lưu receipt theo logical_date/time.
- **Hướng sửa:** Lưu receipt local có khóa user/task/logical_date/scheduled_time, claim nguyên tử trước phát. Khi đổi scheduled_time thì event identity cũng phải đổi.

### P3 (Low)

#### F25 — P3 (Low): Chunk chính vượt ngưỡng cảnh báo build

- **Vị trí:** `src/App.tsx:21`; `src/contexts/AuthSyncContext.tsx:24`
- **Mô tả & bằng chứng:** `npm run build`: index-BfQ-AJ6R.js = 764136 bytes / gzip222.71kB, Analytics=481268 / gzip134.96kB; Vite cảnh báo chunk >500kB. Các view History/Settings/Analytics đã lazy-load, nên không kết luận không có code splitting.
- **Tác động thực tế:** Tăng tải lần đầu/precache, đặc biệt trên thiết bị hoặc mạng yếu; chưa đo LCP/thời gian tải mạng thực.
- **Nguyên nhân gốc:** Đồ thị eager của App/Auth/Today gom React, Dexie, Supabase và DnD vào entry; vendor/chức năng lớn chưa được tách thêm.
- **Hướng sửa:** Phân tích bundle rồi tách auth/backend theo nhu cầu và vendor chunks phù hợp; đo cold start trước/sau, không chỉ nâng chunkSizeWarningLimit.

#### F26 — P3 (Low): Cấu hình Vercel chưa khai báo các security header cơ bản

- **Vị trí:** `vercel.json:8`
- **Mô tả & bằng chứng:** Mảng headers chỉ đặt Cache-Control cho sw.js/registerSW.js/manifest. Không có X-Content-Type-Options, Referrer-Policy, X-Frame-Options hoặc frame-ancestors. Đây là kiểm tra config, không khẳng định header của deployment Vercel thật.
- **Tác động thực tế:** Thiếu lớp phòng thủ chống MIME sniffing, referrer không cần thiết và nhúng app trong frame tại lớp cấu hình dự án.
- **Nguyên nhân gốc:** Chỉ triển khai header phục vụ PWA cache.
- **Hướng sửa:** Thêm nosniff, referrer policy phù hợp và frame policy; thiết kế CSP theo các origin thực dùng (Supabase, font), kiểm tra trên deployment staging để tránh chặn PWA/OAuth.

## 4. Các hạng mục đã xác minh ĐẠT (Verified Pass)

### Phase 1 — Schema & parity

6 interface sync có đúng83 tên field trùng SQL, nullability chính khớp; Dexie có9 object stores (6 sync+3 local) và PK/index phục vụ repository. Dexie khai báo index, không phải schema validation cho toàn record; SQL thiếu constraint đã nêu F18. Danh sách so từng cột nằm trong schema-parity.json và sql-columns.json.

| Bảng sync | Số field | Parity tên cột TS↔SQL |
|---|---:|---|
| user_settings |19| Pass |
| tags |7| Pass |
| recurring_rules |16| Pass |
| tasks |21| Pass |
| time_sessions |12| Pass |
| stretch_logs |8| Pass |

- frequency chỉ daily/weekly/monthly ở TS và CHECK SQL; weekly dùng days_of_week1..7 trong engine. Không còn weekdays trong mã sản phẩm.
- PomoSessionState TypeScript đúng `{cycle,work_target_sec}` nullable; app không ghi break row vào time_sessions. Break phase ở local-only pomo_runtime_state; SYNC_TABLE_ORDER chỉ6 bảng.
- tasks.is_overtime có TS/local-record/SQL và được dùng để không auto-complete lần2.
- SQL partial unique index đúng `(user_id,recurring_rule_id,logical_date) WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL`; chạy thật xác minh active duplicate bị23505, soft-deleted duplicate được tạo lại. Cross-device hòa giải vẫn lỗi F07.
- user_settings không có deleted_at ở cả model và SQL, đúng bảng schema gốc; không tuyên bố đã đáp ứng literal “soft-delete user_settings” của quy tắc tổng quát nếu sau này cần thao tác xóa setting.

### Phase 1 — Parser & thời gian

- Các số không đơn vị phase1/review2PRs/v2.0/read a book không bị bắt nhầm. EN thirty minutes/half an hour, VI nửa tiếng/một tiếng rưỡi đúng;20:00/20h/20h30/8pm/12am/12pm đúng; trước/hạn/deadline/by/before bật deadline; #Study/!cao đúng; trim giới từ rìa đúng các ca thử.
- Transaction startTimer chống hai start đồng thời của cùng task tạo thêm active session trong cùng DB. Nhiều task chạy được. Stopwatch elapsed dùng timestamps, delay100s vẫn100s; target đóng tại10s dù tick100s. Overtime in_progress/completed_at=null/is_overtime=true và tick sau không auto-complete lại.
- Manual session end<=start bị từ chối/không ghi; cutoff02:00 split01:45–02:15 thành900+900; edit/delete làm elapsed thay đổi đúng và enqueue. UI và dữ liệu giữ qua reload.
- Logical date kiểm tra00:00 và02:00 với ISO+07:00; phiên qua hơn2 ngày chia900+86400+86400+900. Không dùng UTC calendar date thay ngày địa phương.
- Monthly31 clamp28/29 tháng2; hai generator đồng thời cùng DB chỉ1 task. Carry-over nhiều lần cộng300+60+120=480, old carried_over, count2, chỉ giữ subtask chưa xong, elapsed task mới0; bỏ qua recurring theo baseline. formatPreviousLogged đúng “Đã làm 30m trước đó”/“Đã làm 1h 30m trước đó”.
- Periodic alert tắt khi0task hoặc tất cả hoàn thành; không Quiet Hours. Scheduled dedupe trong cùng mount/Set đạt, qua reload không đạt F24. Analytics period rỗng trả0%, peak09:45–10:15 chia900s ở9h/10h, hôm nay chưa đạt không xóa streak hôm qua; divisor0 có guard.

### Phase 1 — Stretch & backup

- Union time của2–3timer ở các mốc nguyên chỉ tính1x; engine không phụ thuộc completion100%. Idle>5p reset, QuickDone reset và giữ timer chạy; countdown xong reset; complete/skip Pomo trả cờ khác nhau. Cần sửa reset tại tick kế và thời gian phân số F14/F15.
- Start nghỉ pause danh sách active, reload giữ runtime; resume bỏ qua task completed/deleted và chỉ khởi động các task đủ điều kiện trong danh sách. Khác owner chưa được lọc F08; multi-tab transition chưa nguyên tử F16.
- CSV ba loại có BOM, quote/dấu phẩy/xuống dòng được escape. JSON export gồm6bảng, có stretch_logs; syntax hỏng/root thiếu arrays bị reject, local valid Merge/Replace có transaction. Giới hạn validation và cloud restore đã được ghi thành lỗi, không gộp vào Pass.

### Phase 2 — Local-first, auth & sync

- UI task/session/tag/setting dùng Dexie/repository; không thấy UI gọi .from() Supabase trực tiếp. Auth đi qua context/service. Không có state manager nặng ngoài React/Dexie.
- Static auth: persistSession/autoRefreshToken/detectSessionInUrl=true/flowType=pkce; không có exchangeCodeForSession thủ công trùng; clean URL bỏ code/state/error và token hash. Env thiếu → supabase=null, Guest offline-safe (đã chạy browser).
- Thứ tự bootstrap đọc được: full pull→mergeGuest→ensureSeed→flush→reconcile. Baseline test thứ2device có seed mặc định giữ cloud setting/tags và guest task mới remap tag IDs, migration idempotent. Đây là kiểm thử module có controlled data, không phải đăng nhập thiết bị2 thật.
- applyRemoteRecord dùng timestamp mới hơn và không enqueue echo. UUID session/log mới được merge; remote pause cập nhật ended_at/duration_sec theo timestamp. Không mất outbox khi request trả lỗi RLS/network trong ca retry cơ bản; thứ tự settings→tags→rules→tasks→sessions→logs được test.
- Cleanup auth có unsubscribe auth, removeChannel, clear interval/flush timeout, tháo online/visibility listeners. Seed transaction idempotent chịu concurrent calls hỗ trợ StrictMode. Không đánh dấu đã kiểm chứng React dev StrictMode + OAuth/network side effects thực; production preview không double-invoke effect kiểu development.
- Chưa thực thi OAuth consent/callback thật, Email sign-in/sign-out thật, Supabase Realtime2thiết bị, RLS/PostgREST pagination/retry thực tế, quota/timing của deployment cloud. Không tự tạo account hay dùng credential ngoài scope.

### Phase 3 — Bảo mật & deployment

- Migration tạo đủ SELECT/INSERT/UPDATE/DELETE policy cho cả6bảng. SELECT/DELETE có USING; INSERT có WITH CHECK; UPDATE có cả hai đúng auth.uid()=user_id. PostgreSQL fixture chạy đủ own CRUD và chặn foreign INSERT/owner reassignment, foreign SELECT rỗng/UPDATE-DELETE0rows. Không yêu cầu WITH CHECK cho DELETE hay USING cho INSERT vì không áp dụng.
- Không thấy dangerouslySetInnerHTML/innerHTML hoặc nơi render nội dung user thành HTML trực tiếp; React text rendering được dùng. Download URL tạo từ Blob nội bộ và revoke. Không khẳng định kiểm toán toàn bộ dependency supply chain hoặc CSP penetration test.
- Regex rewrite kiểm tra14path:11PWA/assets path giữ nguyên, /history,/settings,/auth/callback rewrite index.html. Không có lỗi rewrite với các artifact hiện hữu được thử; chưa chạy routing trên Vercel thật. Cache-Control riêng SW/registerSW/manifest có khai báo, headers bảo mật thiếu F26.
- Settings UI chặn âm/0 ở nhiều control; Stretch clamp trên10phút, streak slider10..100 và cutoff select0/60/120/180/240/300. Chưa có ràng buộc an toàn cho mọi đường ghi; F18/F21 là giới hạn thật.

### Phase 4 — Performance & cleanup

- History/Analytics/Settings lazy-load, không nằm chung toàn bộ trong entry. Today query theo [user_id+logical_date]. Các scan allUserTasks/allUserSessions và analytics lọc theo user_id có index; **không gọi đó là scan toàn DB**, nhưng vẫn materialize toàn bộ lịch sử của user. Analytics recompute interval15s, không phải mỗi giây; chart render vẫn mỗi giây F20.
- Ticker interval và visibility listener có cleanup; keyboard/theme/online/offline listeners được tháo; SpeechRecognition stop khi unmount/offline. AudioContext tạo mỗi chime nhưng có ctx.close theo timeout, không có bằng chứng rò rỉ vô hạn AudioContext. Chưa có heap-snapshot soak test nhiều giờ; toast timeout không được hủy khi unmount nhưng là tác vụ hữu hạn, chưa quy kết là memory leak dài hạn.

## 5. Lộ trình vá lỗi đề xuất (chưa thực hiện)

| Ưu tiên | Nhóm | Mục cần sửa | Điều kiện nghiệm thu |
|---|---|---|---|
|1|Bảo vệ dữ liệu & restore|F01,F06,F10|Reject record sai trước ghi; restore không làm trắng app/không đổi account khác; Replace hội tụ local/cloud và dọn runtime/outbox đúng|
|2|Sync nguyên tử & đa thiết bị|F02,F03,F04,F05,F07,F09|ACK đúng revision; tombstone/LWW server; cursor phân trang; recurring canonical/remap; test2DBoffline→online, delayed request, mất Realtime|
|3|Cô lập tài khoản|F08 và kiểm tra selection/drawer/focus|SignOut/A→B→Guest không tick/resume/hiển thị dữ liệu runtime khác owner; test2tab và async bootstrap đang dở|
|4|Timer/Pomodoro/Stretch|F11–F16,F24|Xử lý earliest boundary sau sleep; exactly-once event; complete chỉ khi đủ break; reset bền qua tick; uniontime không drift; transaction giữa tab|
|5|Validation & CSV/SQL|F17,F18,F21|Miền giá trị đồng nhất UI/repo/import/SQL, tham chiếu hợp lệ, JSON Pomo work-only, neutralize formula CSV|
|6|UI correctness/offline|F19,F22,F23|Chip phản ánh đúng tag; cold offline không font request lỗi; sửa tag giữ UUID theo design được duyệt|
|7|Hiệu năng & deploy hardening|F20,F25,F26|Idle giảm commits/chart animation, query theo phạm vi; đo cold-load; security header staging không phá PWA/OAuth|

Mỗi nhóm vá cần regression tương ứng, rồi chạy typecheck/Vitest/build và Playwright production lại. Các probe BUG hiện assert hành vi lỗi; khi vá phải đổi thành assertion bất biến mong muốn, không giữ “xanh” bằng cách giữ nguyên lỗi. Chỉ Go sau các P1 được xử lý, các P2 được quyết định rõ và luồng Supabase staging thật được nghiệm thu.

**Dừng tại báo cáo. Chưa sửa code sản phẩm; chờ lệnh sửa ở lượt tiếp theo.**

## Phụ lục A — Parity từng cột

**user_settings** (19): `user_id`, `theme`, `day_cutoff_minutes`, `pomo_work_min`, `pomo_short_break_min`, `pomo_long_break_min`, `pomo_cycles_before_long`, `alert_enabled`, `alert_interval_min`, `sound_enabled`, `streak_threshold_pct`, `voice_lang`, `stretch_enabled`, `stretch_interval_min`, `stretch_duration_min`, `stretch_idle_reset_min`, `stretch_snooze_min`, `stretch_checklist`, `updated_at`. Không thiếu/thừa cột TS↔SQL.

**tags** (7): `id`, `user_id`, `name`, `color`, `is_default`, `updated_at`, `deleted_at`. Không thiếu/thừa cột TS↔SQL.

**recurring_rules** (16): `id`, `user_id`, `title`, `notes`, `priority`, `tag_ids`, `target_duration_sec`, `scheduled_time`, `is_deadline`, `subtask_templates`, `frequency`, `days_of_week`, `day_of_month`, `is_active`, `updated_at`, `deleted_at`. Không thiếu/thừa cột TS↔SQL.

**tasks** (21): `id`, `user_id`, `logical_date`, `title`, `notes`, `priority`, `tag_ids`, `subtasks`, `target_duration_sec`, `scheduled_time`, `is_deadline`, `status`, `completed_at`, `is_overtime`, `sort_order`, `recurring_rule_id`, `carried_from_task_id`, `carry_over_count`, `previous_logged_sec`, `updated_at`, `deleted_at`. Không thiếu/thừa cột TS↔SQL.

**time_sessions** (12): `id`, `user_id`, `task_id`, `logical_date`, `started_at`, `ended_at`, `duration_sec`, `mode`, `pomo_state`, `is_manual`, `updated_at`, `deleted_at`. Không thiếu/thừa cột TS↔SQL.

**stretch_logs** (8): `id`, `user_id`, `logical_date`, `triggered_at`, `action`, `break_duration_sec`, `updated_at`, `deleted_at`. Không thiếu/thừa cột TS↔SQL.

Local-only: sync_outbox(id,table_name,record_id,operation,updated_at); stretch_runtime_state(id,status,accumulated_active_sec,last_tick_at,idle_since,snooze_until,break_started_at,break_target_sec,paused_task_ids,updated_at); pomo_runtime_state(task_id,phase,cycle,phase_started_at,phase_target_sec,updated_at). Không có ba bảng này trong migration/SYNC_TABLE_ORDER. Các vấn đề isolation runtime/outbox là lỗi logic, không phải mismatch tên cột.

## Phụ lục B — Kết quả từng step Playwright cuối

| Viewport | Nhóm | Step | Trạng thái |
|---|---:|---|---|
| desktop | 1 | Fresh Guest bootstrap / default tags / zero errors | Pass |
| desktop | 2 | Parser complete for phase 1 dalat-planer | Pass |
| desktop | 2 | Parser 30 minutes on leetcode | Pass |
| desktop | 2 | Parser 1 hour on English trước 20:00 | Pass |
| desktop | 2 | Parser speakers for thirty minutes | Pass |
| desktop | 2 | Parser một tiếng rưỡi đọc sách | Pass |
| desktop | 2 | Remove duration chip / title-only Enter | Pass |
| desktop | 2 | Preset 15m | Pass |
| desktop | 2 | Preset 30m | Pass |
| desktop | 2 | Preset 1h | Pass |
| desktop | 2 | Tag chip removal after unknown tag | Fail |
| desktop | 3 | Parallel Stopwatch + Pomodoro increase in real time | Pass |
| desktop | 3 | Drawer notes, priority, multi-tags, deadline, 2 subtasks | Pass |
| desktop | 3 | Manual session invalid, add, edit, delete, reload persistence | Pass |
| desktop | 4 | Focus mode overlay and Esc | Pass |
| desktop | 4 | Target auto-complete / Overtime never completes twice | Pass |
| desktop | 5 | Stretch settings + personal checklist | Pass |
| desktop | 5 | Prompt Snooze and Quick Done branches | Pass |
| desktop | 5 | Countdown pauses two, survives reload, then resumes exact IDs | Pass |
| desktop | 6 | Real mouse drag handle / persistent order | Pass |
| desktop | 6 | N / Search / arrows / Space / F / Esc; input isolation | Pass |
| desktop | 7 | History Calendar and Grouped List open Drawer | Pass |
| desktop | 7 | Analytics periods, finite KPI, chart bounds, square heatmap | Pass |
| desktop | 8 | New tag + weekly recurring rule + theme persistence | Pass |
| desktop | 8 | CSV download BOM and Vietnamese; JSON invalid / Merge / Replace | Pass |
| desktop | 9 | True offline cold lazy routes, task/timer persistence, voice toggle | Pass |
| desktop | 9 | Offline reload has zero failed network requests | Fail |
| desktop | 10 | Overflow Today | Pass |
| desktop | 10 | Overflow History | Pass |
| desktop | 10 | Overflow Analytics | Pass |
| desktop | 10 | Overflow Settings | Pass |
| desktop | 10 | Last task visible and clickable above floating bars | Pass |
| desktop | 10 | Focus overlay overflow / visible controls | Pass |
| desktop | 10 | Stretch modal overflow and reachable controls | Pass |
| mobile | 1 | Fresh Guest bootstrap / default tags / zero errors | Pass |
| mobile | 2 | Parser complete for phase 1 dalat-planer | Pass |
| mobile | 2 | Parser 30 minutes on leetcode | Pass |
| mobile | 2 | Parser 1 hour on English trước 20:00 | Pass |
| mobile | 2 | Parser speakers for thirty minutes | Pass |
| mobile | 2 | Parser một tiếng rưỡi đọc sách | Pass |
| mobile | 2 | Remove duration chip / title-only Enter | Pass |
| mobile | 2 | Preset 15m | Pass |
| mobile | 2 | Preset 30m | Pass |
| mobile | 2 | Preset 1h | Pass |
| mobile | 2 | Tag chip removal after unknown tag | Fail |
| mobile | 3 | Parallel Stopwatch + Pomodoro increase in real time | Pass |
| mobile | 3 | Drawer notes, priority, multi-tags, deadline, 2 subtasks | Pass |
| mobile | 3 | Manual session invalid, add, edit, delete, reload persistence | Pass |
| mobile | 4 | Focus mode overlay and Esc | Pass |
| mobile | 4 | Target auto-complete / Overtime never completes twice | Pass |
| mobile | 5 | Stretch settings + personal checklist | Pass |
| mobile | 5 | Prompt Snooze and Quick Done branches | Pass |
| mobile | 5 | Countdown pauses two, survives reload, then resumes exact IDs | Pass |
| mobile | 6 | Desktop DnD / keyboard | Skipped |
| mobile | 7 | History Calendar and Grouped List open Drawer | Pass |
| mobile | 7 | Analytics periods, finite KPI, chart bounds, square heatmap | Pass |
| mobile | 8 | New tag + weekly recurring rule + theme persistence | Pass |
| mobile | 8 | CSV download BOM and Vietnamese; JSON invalid / Merge / Replace | Pass |
| mobile | 9 | True offline cold lazy routes, task/timer persistence, voice toggle | Pass |
| mobile | 9 | Offline reload has zero failed network requests | Fail |
| mobile | 10 | Overflow Today | Pass |
| mobile | 10 | Overflow History | Pass |
| mobile | 10 | Overflow Analytics | Pass |
| mobile | 10 | Overflow Settings | Pass |
| mobile | 10 | Last task visible and clickable above floating bars | Pass |
| mobile | 10 | Focus overlay overflow / visible controls | Pass |
| mobile | 10 | Stretch modal overflow and reachable controls | Pass |

Raw JSON có duration, detail, stack assertion và diagnostic: `_audit_e2e/logs/e2e-results.json`. Supplemental thực thi: adversarial-results.json (3ca), supplement-results.json (boundaries/scheduled/empty-adherence), runtime-results.json. Trong main suite, lỗi pageerror=0; lỗi mạng font được giữ nguyên để đánh Fail tiêu chí offline. Trong adversarial suite pageerror được kỳ vọng/tái hiện và ghi riêng.

## Phụ lục C — Lệnh tái chạy & quản lý artifact

```powershell
npm run typecheck
npm test
npm run build
npm run preview -- --port 4173 --strictPort
# Ở terminal khác:
node _audit_e2e/run.mjs
$env:TZ='Asia/Ho_Chi_Minh'
npx vitest run --config _audit_e2e/vitest.config.ts
node _audit_e2e/sql.mjs
node _audit_e2e/adversarial.mjs
node _audit_e2e/runtime.mjs
node _audit_e2e/supplement.mjs
node _audit_e2e/artifacts-check.mjs
```

Giữ nguyên `_audit_e2e/` để tái hiện: scripts/config, logs, traces.zip, ảnh và CSV/JSON dữ liệu tổng hợp. Playwright và @electric-sql/pglite được cài **chỉ ở `_audit_e2e/package.json` + package-lock/node_modules**, không thêm devDependency vào root. Chromium đã kiểm tra chạy headless; script install log được lưu. Không xóa thư mục này tự động vì đây là bằng chứng theo yêu cầu. `docs/AUDIT_REPORT.md` là file báo cáo duy nhất trong docs được tạo/sửa.

Các log baseline giữ toàn bộ output; log lần đầu có hậu tố initial/before-strict-offline nhằm minh bạch lỗi harness đã loại. Lần cuối của main runner trả exit1 khi có assertion Fail; engine characterization trả exit0 có chủ đích. Các script probe bổ sung không gán exit1 cho lỗi nghiệp vụ đã tái hiện thành công.

Preview process đã được dừng sau khi hoàn tất lấy bằng chứng; kết quả kiểm tra cổng/process cuối lưu tại `_audit_e2e/logs/cleanup.txt`.


## Resolution & Re-Verification Log — 2026-12-05 (Asia/Saigon)

### Phán quyết mới: **Conditional Go**

Toàn bộ **11 P1 + 13 P2 + 2 P3** đã có bản vá và kiểm chứng cục bộ. Phán quyết NO-GO ở đầu báo cáo là kết quả baseline, được thay thế bởi phán quyết có điều kiện này cho mã hiện tại. Chưa xác nhận deployment Vercel/Supabase thật: cần áp dụng migration, kiểm tra dữ liệu legacy, rồi nghiệm thu OAuth/Email, Realtime hai thiết bị và response headers trên staging trước khi GO cho dữ liệu quan trọng.

**Ranh giới hai Wave:** Wave 1 hoàn tất kiểm tra, tắt preview và được commit local riêng thành **`6e91591`** (`fix: resolve all Wave 1 P1 data and sync findings`) trước khi sửa Wave 2. Commit gồm code/test/migration và dependency phục vụ test PostgreSQL; không chứa `_audit_e2e/`, `.env*` hoặc báo cáo audit. Không chạy `git push`. Tại thời điểm kiểm định ban đầu, Wave 2 ở working tree để review; xem mục đóng gói ở cuối báo cáo cho trạng thái mới nhất. Không sửa `v0/`.

### Resolution Wave 2

| Finding ID | Thay đổi cuối cùng | File chính | Regression / bằng chứng | Kết quả |
|---|---|---|---|---|
| F12 | Claim hết nghỉ Pomodoro trong transaction, lưu `break_notified_at`; không phát lại sau reload hoặc từ tab khác | `timerEngine.ts`, `models.ts` | `wave2.test.ts`: F12; adversarial Desktop/Mobile: đúng 1 toast | Pass |
| F13 | Engine xác thực deadline của break; nút complete bị disable trước hạn; skip không reset Stretch | `timerEngine.ts`, `ActiveTimersBar.tsx`, `FocusModeOverlay.tsx` | F13 unit; adversarial: còn 00:59 không complete được | Pass |
| F14 | Reset giữ anchor ở chính thời điểm reset khi timer khác còn chạy | `stretchEngine.ts` | F14: reset +100, tick +101 chỉ cộng 1 giây | Pass |
| F15 | Anchor chỉ tiến theo số giây thực đã cộng, giữ phần milliseconds dư qua reload | `stretchEngine.ts` | F15: 10 tick × 0,9 giây = 9 giây, hai timer vẫn 1x | Pass |
| F16 | Toàn bộ transition start/tick/resume Stretch nguyên tử; start/resume idempotent | `stretchEngine.ts` | F16: hai connection chỉ 1 log, resume đúng danh sách một lần | Pass |
| F17 | Text CSV có tiền tố công thức, kể cả sau whitespace/control, được thêm apostrophe; số giữ kiểu số | `backupEngine.ts` | F17: `=`, `+`, `-`, `@`, tab/CR/NUL; BOM và escaping vẫn đạt | Pass |
| F18 | CHECK cho domain/JSON work-only và FK composite theo owner; tag references có deferred constraint trigger; manual session kiểm tra parent/date/mode | `0003_wave2_validation.sql`, `backupValidation.ts`, `sessionRepo.ts` | `wave2Sql.test.ts`: orphan/cross-owner/JSON sai bị reject; transaction có dependency hợp lệ được nhận | Pass cho ghi mới; legacy cần validate |
| F19 | Token có vị trí trong chuỗi gốc; × xóa token thật khỏi input rồi parse lại; không ghép hai mảng tag bằng index | `smartParser.ts`, `SmartQuickAdd.tsx` | F19 unit và `wave2.mjs` trên cả hai viewport: tag/duration/time/deadline/priority không tái xuất hiện | Pass |
| F20 | Idle clock không render mỗi giây; không ghi runtime chỉ để đổi timestamp; memo card/callback/chart datasets; Analytics dùng query theo kỳ/84 ngày và chỉ giữ summary cho streak all-time; cleanup toast timeout | ticker, Today/TaskCard, Analytics view/engine | `wave2-runtime-results.json`: idle **0 commit/3,3s**, Analytics **0 commit/3,3s** sau warm-up (baseline 6/203) | Pass |
| F21 | Giới hạn integer/finite dùng chung UI/repository/import và SQL; manual session lỗi không ghi, UI báo lỗi | `validation.ts`, settings/session repo, Settings/Drawer, migration 0003 | F21 parameterized unit + PostgreSQL + browser: 42 chữ số bị clamp về 1440 | Pass |
| F22 | Inter self-host qua Fontsource, chỉ đóng gói 3 subset; loại CDN Google Fonts; font nằm trong precache | `fonts.css`, `main.tsx`, `index.html`, package files, `public/assets/inter-OFL.txt` | Main group 9 Desktop/Mobile: cold offline reload **0 requestfailed/console/pageerror**; 3 WOFF2 trong SW | Pass |
| F23 | Edit tên/màu tag qua repository hiện hữu, giữ UUID và liên kết task | `SettingsView.tsx`, `tagRepo.ts` | F23 unit + browser Desktop/Mobile, UUID/tag_ids giữ nguyên | Pass |
| F24 | Receipt local theo owner/task/logical_date/scheduled_time, claim nguyên tử và bền qua reload; đổi giờ tạo identity mới | `alertEngine.ts`, runtime envelope, Dexie v3 | F24: reload/two connection/time change/reset; supplement không báo lại sau reload; upgrade v2→v3 giữ paused IDs | Pass |
| F25 | `manualChunks` tách charts, Dexie, Supabase, DnD và icons; không nâng ngưỡng cảnh báo | `vite.config.ts` | Entry **398.88 kB**, chunk lớn nhất **475.16 kB**; build không cảnh báo >500 kB | Pass |
| F26 | `nosniff`, strict-origin-when-cross-origin, DENY, CSP frame-ancestors/base-uri/object-src; giữ headers PWA | `vercel.json` | `wave2-static-gate.json`; routing/PWA artifacts hợp lệ. Response headers deployment cần staging | Pass config; staging pending |

Các giới hạn Settings được ghi rõ để dùng thống nhất: cutoff `0..1439`, streak `0..100`, Pomodoro work/short/long và các khoảng nhắc/idle/snooze `1..1440` phút, cycles `1..100`, Stretch duration `1..10` phút. Repository/import reject dữ liệu ngoài miền; UI clamp và báo điều chỉnh. Timer duration vẫn dùng giây nguyên đúng schema.

### Re-Audit Gate

| Kiểm tra riêng | Kết quả cuối | Bằng chứng |
|---|---|---|
| `npm run typecheck` | Pass, strict/noUnused | Đã thực thi sau các thay đổi cuối |
| `npm test` | **15 file, 91/91 Pass**, gồm hai bộ migration PostgreSQL/PGlite | `wave1.test.ts`, `wave1Sql.test.ts`, `wave2.test.ts`, `wave2Sql.test.ts` và test nền |
| Vitest audit config riêng | **29/29 Pass**; các probe BUG của cả hai Wave đã đổi sang assertion bất biến mong muốn | `_audit_e2e/logs/wave2-engine-audit.log`, `engine-results.json` |
| `npm run build` | Pass, **không cảnh báo chunk lớn**; 26 precache entries, khoảng 1594 KiB | `_audit_e2e/logs/wave2-build.log`, `wave2-artifacts.log` |
| Full Playwright production | **66 Pass, 0 Fail, 1 Skip**: Desktop 34 Pass; Mobile 32 Pass + 1 Skip dành riêng cho desktop keyboard/DnD | `_audit_e2e/logs/e2e-results.json`, trace/screenshot mỗi nhóm |
| Diagnostics toàn main suite | **0 console/pageerror/requestfailed/HTTP error** | `diagnostics: []` trong kết quả main suite |
| Adversarial | **3/3 Desktop + 3/3 Mobile Pass**, không pageerror | `adversarial-results.json`, `adversarial-wave2-mobile-results.json` |
| Kịch bản bổ sung | Wave 1 3/3; chips/tag/settings 6/6; scheduled/empty analytics, runtime và artifacts Pass | `wave1-e2e-results.json`, `wave2-extra-results.json`, `supplement-results.json`, `wave2-runtime-results.json` |
| Cold load bổ sung | 3 context sạch mỗi viewport; FCP Desktop 300–448ms, Mobile 156–236ms | `wave2-cold-load.json`; localhost, không throttle, không có timing baseline của build gốc nên không suy thành cải thiện mạng production |
| Preview cleanup | **Đã tắt**; cổng 4173 không có listener, không còn Node preview tương ứng | `_audit_e2e/logs/wave2-cleanup.txt` |

**Sửa harness minh bạch:** supplement dùng giờ giả lập 12:00 để lịch 08:00 chắc chắn đã tới hạn, không phụ thuộc giờ thực lúc chạy. Một lượt main suite đọc IndexedDB ngay sau click Pause trước khi async transaction đóng phiên commit; giữ log ở `wave2-before-offline-commit-wait.json`. Harness hiện chờ start/pause commit và vẫn assert duration ≥2 giây. Sau thay đổi harness đã chạy lại **toàn bộ** suite với kết quả 66/0/1 ở trên, không gộp một lượt retest riêng thành full-run xanh.

### Migration và điều kiện trước GO

1. IndexedDB **version 3**: nâng từ v1/v2 đã có regression; vẫn đúng 9 stores (6 sync + 3 local). Runtime receipts là field local-only trong envelope theo owner, không sync lên Supabase.
2. Trên Supabase, chạy **migration mới `0002_wave1_sync_integrity.sql` rồi `0003_wave2_validation.sql`**, sau `0001_initial_schema.sql` hiện hữu. Không sửa/chạy lại 0001 để vá schema đã deploy; không tự chạy SQL lên cloud trong lượt này.
3. Migration 0003 dùng **NOT VALID** cho CHECK/FK trên DB cũ để không xóa hoặc sửa thầm dữ liệu legacy. Mọi insert/update mới vẫn bị kiểm tra. Trước khi GO, rà legacy (kể cả tag_ids không có tag cùng owner), sửa có kiểm soát rồi `VALIDATE CONSTRAINT` các constraint `cadence_*` chưa validated. Không tuyên bố đã kiểm chứng dữ liệu cloud thật.
Script `_audit_e2e/sql.mjs` vẫn là reproduction lịch sử chỉ nạp migration 0001; cổng SQL cho mã sau vá là hai file `src/sync/__tests__/wave1Sql.test.ts` và `wave2Sql.test.ts`, chạy trong `npm test`.

4. Nghiệm thu staging: OAuth/Email sign-in/out; offline→online, Realtime hai thiết bị và Replace trên Supabase thật; xác nhận response headers Vercel và PWA/OAuth không bị chặn. PGlite và client sync có kiểm soát không thay thế các bước này.

`_audit_e2e/` được giữ nguyên làm nơi chứa harness/evidence theo yêu cầu; chưa xóa hoặc chuyển thành `e2e/`. File license OFL của Inter được phân phối cùng font. Sau khi bổ sung license, build lại đã xác minh SHA256 JS/CSS/WOFF2/HTML khớp chính xác các artifact vừa kiểm thử.


### Kiểm định lại theo yêu cầu — 2026-12-05T12:32:54+07:00 (Asia/Saigon)

Đã đọc lại AGENTS.md, master spec (ưu tiên Patch v1.1) và toàn bộ F12–F26. Các bản vá Wave 2 vẫn đầy đủ trong working tree; không cần sửa thêm mã sản phẩm. Không sửa v0/, không xóa `_audit_e2e/`, không tạo commit/push thêm. Phán quyết giữ **Conditional Go** với các điều kiện migration/legacy/staging đã nêu phía trên.

#### Typecheck

`npm run typecheck`: **Pass**. Log: `_audit_e2e/logs/wave2-recheck-typecheck.log`.

#### Vitest

`npm test`: **15 file, 91/91 Pass**; audit riêng **29/29 Pass**. Log: `wave2-recheck-test.log`, `wave2-recheck-engine-audit.log`.

#### Production build

`npm run build`: **Pass**, không cảnh báo chunk vượt ngưỡng mặc định. Chunk lớn nhất **475165 bytes**; font local nằm trong precache. Có thông tin PLUGIN_TIMINGS về thời gian callback PWA khi build, không phải cảnh báo kích thước chunk. Log: `wave2-recheck-build.log`.

#### Playwright production và Offline PWA

Đã chạy lại **toàn bộ** main runner: **66 Pass, 0 Fail, 1 Skip** (Desktop 34 Pass; Mobile 32 Pass, 1 Skip desktop-only). `diagnostics=[]`: không console error, pageerror, requestfailed hay HTTP error, gồm cold offline reload. Kết quả: `e2e-results.json`, `wave2-recheck-playwright.log`; kết quả full-run trước đó giữ tại `wave2-prior-full-pass.json`.

Đã chạy lại adversarial ở hai viewport (3/3 mỗi viewport), supplement, Wave 1 scenarios (3/3), Wave 2 scenarios (6/6), runtime profiling, cold-load samples và artifacts-check: **Pass**. Idle/Analytics sau warm-up đều **0 commit/3,3 giây**. Bản ghi mới nằm trong các file kết quả tương ứng ở `_audit_e2e/logs/`.

**Preview đã dừng sạch**: không listener cổng 4173, không Node preview còn chạy. Bằng chứng: `wave2-recheck-cleanup.txt`. Chưa chạy migration lên Supabase hoặc deploy Vercel trong lượt kiểm định này.


### Đóng gói Wave 2 và E2E chính thức — 2026-12-05T13:01:00+07:00 (Asia/Saigon)

Theo lựa chọn của người dùng, đã chuyển các kịch bản browser cần giữ sang `e2e/scenarios/`, giữ công cụ chụp layout mobile trong `e2e/tools/`, và xóa `_audit_e2e/` cũ cùng screenshots/traces/logs, dependency/lockfile lồng và các công cụ audit tạm. Các đường dẫn `_audit_e2e/` ở những mục phía trên là bằng chứng lịch sử trước lần dọn này, không còn là lệnh/path vận hành hiện tại.

Lệnh chuẩn: **`npm run test:e2e`**. Runner dùng Playwright devDependency ở root, tự build production, tự khởi động preview riêng và dừng preview trong finally. Không tái sử dụng/dừng server có sẵn. Kết quả sinh ra chỉ vào `test-results/e2e/`, được gitignore cùng `playwright-report/` và `blob-report/`. `e2e/` đã bị loại khỏi tsconfig/Vitest; regression engine/SQL chính thức tiếp tục nằm trong `src/**/__tests__/`.

| Kiểm tra sau đóng gói | Kết quả |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | **15 file, 92/92 Pass**, thêm kiểm chứng script SQL preflight và validate chạy tay |
| `npm run build` | Pass; không cảnh báo chunk lớn |
| `npm run test:e2e` | **10/10 bước runner Pass** (production build + 9 scenario groups); main suite **66 Pass, 0 Fail, 1 Skip desktop-only**, diagnostics rỗng |
| Runner khi browser không tồn tại | Exit 1 như mong đợi; preview đã dừng, HTTP không truy cập được |
| Ignore/artifacts | Chỉ source/docs/config được đưa vào commit; output browser nằm trong thư mục ignore |

Không chuyển bộ probes Vitest/SQL baseline tạm sang runner browser. Các regression thay thế đang được chạy bằng `npm test`; bộ 29 probe audit từng chạy ở các lượt trước đã được loại cùng thư mục audit tạm theo yêu cầu dọn dẹp. Hướng dẫn vận hành hiện tại ở `e2e/README.md` và `docs/SUPABASE_UPGRADE.md`.

SQL Dashboard đã có hai script sẵn chạy: `supabase/manual/legacy_preflight.sql` (hoạt động cả trước migration 0003, dùng helper pg_temp, trả UUID vi phạm và không sửa/xóa dữ liệu nghiệp vụ) và `supabase/manual/validate_wave2.sql` (transaction kiểm tra tag references, đúng 9 VALIDATE CONSTRAINT và SELECT trạng thái cuối). Vitest đã thực thi preflight trên legacy lỗi trước 0003, xác nhận validate thất bại khi còn lỗi và cả 9 constraint validated sau khi sửa fixture mà vẫn giữ record cũ. Không tự chạy SQL lên Supabase hoặc git push. Phán quyết deployment vẫn **Conditional Go** cho đến khi hoàn tất legacy validation và staging đã nêu trên.
