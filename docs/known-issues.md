# Vấn đề đã biết

Bug và giới hạn đã thấy nhưng chưa sửa. Mỗi mục nên sửa ở một commit hoặc PR riêng, kèm test.

## Bug có từ trước (thấy trong đợt refactor)

Đã sửa hết.

## Còn lại sau đợt sửa review (2026-10)

- **`content.js` có 2.861 dòng** (`wc -l`; 2.854 trước nút ⏸ Pause của run panel; 2.846 trước plan 25 — thêm 8 dòng cho ▶ Go on / ⤼ Step của run panel; 2.814 trước plan 23 — thêm 15 dòng cho 🎯 Pick it lúc chạy; từ 3.343; 2.273 trước khi thêm Element preview — 👁 và tên phần tử đã pick;
  2.623 trước plan 22, thêm khoảng 70 dòng cho 🩹 `_locatorNote` và 120 dòng cho ✓ Check lúc ghi — menu của nó nằm ở
  `content-overlays.js`). Đợt plan 9 chuyển countdown, prompt khi action lỗi và thanh
  segment sang `content-overlays.js`, worker chỉ nạp khi cần (2.278 → 2.040), rồi thêm khoảng 100 dòng cho
  "Choose item #" trong danh sách ảo hoá, rồi khoảng 25 dòng cho Assert (plan 10: `CHECK_CONDITION` trả thêm `found` /
  `actual`), rồi khoảng 105 dòng ở plan 16 (tên bước `_humanName`, khung đang ghi, câu "not found"). Xuống dưới 2.000 phải chuyển cả Element picker: popup gửi `START_PICK_MODE`
  thẳng vào tab ở ba chỗ, và recorder dùng chung `pickerMode` / `_extIsOurChrome` với nó.

- **`verify --eslint` đếm cả worktree lồng trong repo.** Session chạy trong `.claude/worktrees/…` để lại một bản code
  ngay trong thư mục repo, và `tools/eslint.config.mjs` không bỏ qua `.claude/`, nên số cảnh báo nhân lên (97 → 229).
  Tạm thời so baseline bằng `npx eslint@9.39.5 -c tools/eslint.config.mjs --ignore-pattern ".claude/**" .`; sửa hẳn là
  thêm `.claude/**` vào `ignores` của file cấu hình.

## Giới hạn của tính năng

- **Assert `elementExists` / `elementVisible` với selector đã hỏng ra ✗ Failed, không ra ⚠ Test broken.** Với loại kiểm
  sự có mặt, "không thấy phần tử" chính là câu trả lời, nên không phân biệt được app không hiện phần tử với selector
  hết khớp. Loại kiểm chữ / giá trị / class / thuộc tính thì phân biệt được: không thấy phần tử → ⚠.
- **Assert chờ cố định 5 s** (bằng thời gian chờ phần tử của action), chưa chỉnh được cho từng Assert; trang chậm hơn thì
  đặt một Wait trước nó.
- **Bug report chỉ có cho Play và Resume.** Sequence và CSV run có kết luận (thông báo, cột Run Result) nhưng không có
  `lastRun`, thẻ Last run hay bug report.
- **Ảnh lúc lỗi chỉ chụp được khi tab chạy là tab đang hiện trong cửa sổ của nó** (`captureVisibleTab` chỉ chụp tab
  đó). Run ở tab nền thì báo cáo ghi "No screenshot".
- **Bug report lấy giá trị biến đã lưu, không phải giá trị lúc chạy** — `lastRun` không giữ chúng (biến Random, CSV,
  Read DOM có thể khác); báo cáo ghi rõ điều này.
- **Giá trị variable của mỗi run (plan 28)** nằm trong IndexedDB `PocketQA_RunValues`, không vào backup. Mỗi scenario
  giữ 20 lần chạy mới nhất, mỗi dòng CSV là một lần: CSV từ 20 dòng trở lên đẩy hết giá trị của các run trước, và dòng lỗi
  nằm trước 20 dòng cuối chỉ còn trong file kết quả. Giá trị cắt ở 500 ký tự, mỗi lần chạy tối đa 16 KB. Mật khẩu nhận ra
  qua dấu 🔒 của bước hoặc qua tên biến; mật khẩu nằm trong biến tên khác mà không gõ qua bước 🔒 thì vẫn được lưu. Scenario
  chỉ chạy bằng CSV hay Sequence xem ở Dashboard → Runs (popup chỉ mở All runs từ thẻ Last run).
- **Lỗi nằm trong scenario khác (Switch chạy vào):** bấm dòng lỗi trên thẻ Last run nhảy theo số bước trong scenario
  gốc, có thể trỏ nhầm hàng; trace và bug report thì kể lỗi trên bước Switch đó.
- **Lần Resume không bao giờ ghi `✓ Finished · no checks`:** các Assert trước checkpoint đã chạy ở lần bị cắt, nên lần
  chạy tiếp không biết tổng số Assert và vẫn ghi `✓ Passed` khi không có lỗi. Sequence và CSV run cũng không đếm.
- **Tên bước lấy từ trang** (plan 16) chỉ có ở bước ghi từ bản này trở đi; bước ghi trước đó vẫn hiện selector. Trên
  trang đặt `aria-label` chung chung, tên có thể không nói đúng phần tử — sửa ở ô **Label** khi Edit.
- **Dấu 🔒 của bước gõ vào ô mật khẩu mất khi Save Edit** (form dựng lại action từ đầu); mật khẩu vẫn nằm nguyên văn
  trong scenario, file JSON và code export như trước.
- **👁 / tên element đã pick:** "Under this popup" giờ dựa vào vị trí thật của popup: popup gửi `screenX/screenY`, cỡ và
  `devicePixelRatio`, trang đổi sang px của mình (`_popupRectOnPage`, zoom = DPR trang ÷ DPR popup). Trước 2026-11-12 trang
  đoán popup nằm sát mép phải cửa sổ — trên Edge lệch 253 px (popup thật ở x 242, đoán x 495; bên phải icon còn ⋯, profile,
  Copilot) và bỏ qua zoom. Đo lại với popup thật trên Edge: x 242 ở 100%, 383 × 480 tại x 193 ở 125% (lệch tối đa 4 px);
  phần tử ở mép phải không còn bị báo, phần tử dưới popup thì có. Còn lại: phần tử trong iframe không bao giờ bị báo là
  dưới popup; trình duyệt không cho `screenX` (vd. Linux Wayland trả 0) thì vùng tính sai. Popup không
  báo cho trang khi nó đóng, nên viền còn lại (Esc lúc đang rê, hoặc phần tử nằm dưới popup) chỉ mất khi bấm vào trang
  hoặc sau 10 s. Action cũ mở để Edit chưa có tên phần tử: dòng ghi "Picked element" cho tới lần rê / bấm đầu tiên.
  Tên trên dòng Picked chỉ giữ trong form (draft, pick), không lưu vào action.
- **Sửa ô Drop on sau khi pick vẫn phát lại phần tử đã pick:** `_buildDragdrop` lưu `targetSelectors` của lần pick dù ô đã
  sửa (khác ô Selector, nơi chữ gõ khác thì bỏ lần pick). 👁 của ô Drop on làm theo đúng điều đó, nên nó chỉ phần tử đã pick
  chứ không phải chữ trong ô. Bấm ✕ Clear trước khi gõ target khác.
- **Ảnh Visible chụp trong lúc đang ghi có cả khung `● Recording — Pocket QA`** ở góc dưới phải. Ảnh Full page,
  Scroll, Segment và Element thì ẩn nó như mọi overlay của extension.

- **Recorder ghi tab bắt đầu ghi, và tab nó mở ra (plan 23, ↗ Switch tab).** Tab do tab đang ghi mở ra được theo khi
  người dùng chuyển sang nó (`tabs.onActivated`); tab mở ngầm (Ctrl + click) chưa được theo cho tới lúc đó. Thao tác ở
  một tab khác bất kỳ vẫn không được ghi. Chỉ đổi focus giữa hai cửa sổ (không đổi tab đang hiện của cửa sổ nào) thì
  không có `onActivated`, nên không ghi bước ↩ — đóng tab con, hoặc bấm vào tab cha, thì có.
- **Các bước đi qua CDP chỉ với tới frame cùng origin với trang:** Upload File, mở Dropdown và đo phần tử khi chụp ảnh
  phần tử. Frame khác origin chạy ở tiến trình khác; `chrome.debugger` chỉ gửi lệnh tới đó được từ Chrome 125, còn
  `minimum_chrome_version` là 109. Ở frame đó Upload File và chụp phần tử báo lỗi nói rõ lý do; Dropdown được mở bằng
  click của chính trang (không phải click trusted), như trước.
- **Dropdown "Choose item #" với danh sách ảo hoá** (chỉ render các item đang thấy): list được nhận ra khi phần tử
  cuộn của nó cao hơn tổng các item đang render cộng thêm một màn của nó. Hàng cao bằng nhau thì cuộn thẳng tới item;
  hàng cao khác nhau thì cuộn từ đầu từng trang và dừng sau 5 giây, nên list rất dài loại này báo lỗi kèm số item đã
  thấy. `random` với hàng cao bằng nhau thử tối đa 10 lần nếu trúng item bị tắt hoặc rỗng.
- **Switch Always chỉ nhắm tới scenario khác.** "Nhảy tới action #N trong scenario này" vẫn làm bằng case default ở
  chế độ theo biến.
- **Trang web dò được Pocket QA đã được cài.** Các file dbtools trong `web_accessible_resources` có URL cố định
  (`chrome-extension://<id>/dbtools/…`), nên trang nào cũng `fetch` được chúng. `"use_dynamic_url": true` chặn được
  việc này, nhưng làm hỏng dbtools: Chrome từ chối các `import` tĩnh giữa các module dbtools, và panel không còn được
  gắn vào trang Adminer (đã thử trên Edge, 2026-10-07). Chỉ sửa được khi dbtools được gộp thành một classic content
  script, tức là cần bundler — trái với quy tắc "không có build step".
- **Chrome 109–110 không có `color-mix()`.** `minimum_chrome_version` giữ 109 (bản cuối trên Windows 7/8.1). Khoảng
  100 khai báo CSS của popup, editor và SQL cases dùng `color-mix()` cho nền nhạt, viền, bóng và vòng focus. Trên
  109–110, khai báo đó thành `unset`: nền trong suốt, viền và bóng mất; chữ, layout và thông tin vẫn đủ. Hai tín
  hiệu trạng thái chỉ hiện bằng màu đó có màu thay thế trong `@supports not (color: color-mix(…))`: case header
  đang là chỗ thả khi kéo action (`02-action-list.css`) và vòng focus của công tắc Highlight (`11-highlight.css`).
  Màu dự phòng phải đặt trong `@supports`: viết ngay phía trên thì không có tác dụng, vì khai báo dùng `var()` không
  bị bỏ qua lúc parse.

- **🩹 Kiểm bộ định vị (plan 22) chỉ có ở bước chạy qua `PLAY_ACTION` (click, input, hover, kéo thả) và ở Assert /
  Condition.** Read DOM, Upload File, Dropdown mở qua CDP và chụp phần tử chưa ghi chú. Chỉ Play và Resume giữ ghi chú
  (Sequence và CSV không có thẻ Last run). Phát lại vẫn dùng locator đầu tiên tìm ra phần tử, như 5 định dạng xuất:
  ghi chú chỉ báo, không đổi phần tử được bấm.
- **Lịch sử chạy (plan 22) chỉ hiện trên thẻ Last run**, tức là cho scenario của lần Play / Resume gần nhất. Scenario
  chỉ chạy bằng Sequence hay CSV có lịch sử nhưng chưa có chỗ hiện. Lần chạy CSV và lần bị Stop không được tính vào
  Flaky? / Failing since.
- **✓ Check lúc ghi (plan 22):** khi đã bấm ✓ Check, trang chỉ đổi con trỏ thành dấu thập, chưa viền phần tử dưới chuột.
  Listener capture đặt ở `window` của trang vẫn thấy `pointerdown` / `mousedown` của cú bấm chọn; listener ở document
  trở xuống thì không.
- **▶ Chạy một đoạn (plan 23):** chỉ hỏi về biến của Read DOM / Screenshot → Variable bị bỏ qua. Trạng thái khác mà các
  bước trước tạo ra (đăng nhập, giỏ hàng, trang đang mở) thì không biết: trang phải đang ở đúng chỗ. Play #1–#N vẫn kết
  thúc run ở #N; muốn xem trang giữa chừng rồi đi tiếp trong cùng run thì dùng ● Pause before (plan 25).
- **⏸ Điểm dừng (plan 25):** Undo, Restore, Import không dời điểm dừng (chèn / xoá / kéo bước thì có): chấm đỏ hiện
  trên list, sai chỗ thì đặt lại. Thời gian dừng tính vào thời gian của run (Run history, thông báo). Sửa bước lúc đang
  dừng: chỉ bước sắp chạy được đọc lại (mỗi lần dừng), không phải các bước sau; Switch thì không đọc lại. Điểm dừng
  của scenario đã xoá còn lại trong `breakpoints` (vài byte). Ô "Step through" của ý tưởng không làm: ● ở #1 rồi ⤼ Step.
- **🎯 Pick it (plan 23):** không có cho Drag & drop (hai phần tử), bước có Child Condition (selector là phần tử cha), Assert
  (Assert sai không dừng run) và bước không có phần tử. Locator có `${…}` bị thay bằng locator cố định của phần tử đã
  chọn (khung xác nhận nói trước). Thứ tự locator vẫn như lúc pick bằng form.
- **📱 Run as (plan 23):** click của playback là sự kiện chuột, không phải chạm — trang chỉ nghe `touchstart` thì không
  phản ứng. Thiết bị / mạng chỉ áp cho tab run bắt đầu; tab mới mà bước ↗ đi tới chạy như trình duyệt. DevTools đang mở
  trên tab thì Chrome không cho gắn debugger: run báo và chạy như trình duyệt. Thanh vàng "started debugging" hiện suốt
  lần chạy. Bản export: Selenium / Robot / Java chỉ Chrome và Edge (CDP); Bookmarklet không có.
- **↗ Switch tab (plan 23):** Resume sau khi tab con tải lại chạy tiếp trên tab đó nhưng mất danh sách tab đã đi qua, nên
  bước ↩ sau đó báo lỗi "No tab to go back to". Hai tab mở gần như cùng lúc: bước ↗ lấy tab mở trước. Bookmarklet bỏ qua
  bước này.
- **🧪 Dữ liệu thử (plan 23):** ngày theo múi giờ của máy chạy (bản export: máy chạy code). Danh sách họ / tên nhỏ (15 họ,
  10 đệm, 20 tên tiếng Việt; 12 + 12 tiếng Anh) nên tên có thể trùng giữa các lần chạy; email và UUID thì gần như không.
- **📋 Copy sau khi chụp (plan 24):** chỉ trang có focus và là secure context mới ghi được clipboard. Trang `http://`
  (không phải localhost), trang mất focus lúc chụp xong, `chrome://` → không copy, toast / thông báo nói vậy; 📋 Copy
  trong Recent captures (popup) thì luôn được. Window capture copy khung hình *trước* khi worker đóng watermark, nên ảnh
  trong clipboard không có watermark (file đã lưu thì có).
- **🖼 Recent captures (plan 24):** không nằm trong Backup / Restore (tới 50 MB ảnh). Ảnh chỉ ở máy này, trong IndexedDB
  của extension; gỡ extension là mất.
- **📱 All sizes (plan 26):** trang không được tải lại ở mỗi cỡ. CSS (bề rộng, `hover`, `pointer`) đổi theo cỡ ngay,
  nhưng trang chọn layout theo user agent lúc tải (server trả HTML khác cho điện thoại) thì vẫn giữ layout desktop —
  với trang như vậy, dùng 📱 Run as và bước Screenshot full page. Ảnh chụp ở 1x (theo CSS px), không nét bằng 2x / 3x
  của máy thật. Luôn lưu vào thư mục `<prefix>_sizes_<giờ>/`, kể cả khi bật "Ask where to save": nếu hỏi thì sẽ là năm
  hộp Save As. Phần tử gây tràn ngang được tìm trong DOM thường, không tìm trong shadow root. Không chạy khi có run đang
  chạy. Trong Edge headless (e2e), sau mỗi lần debugger tách khỏi tab thì trang hẹp đi bằng bề rộng một thanh cuộn
  (1000 → 968 px); chụp Full cũng bị như vậy.
- **🖍 Highlight vẽ bằng CSS Custom Highlight API (plan 24):** trang tự đổi chữ bên trong một đoạn đã tô thì Range co lại
  và highlight không hiện nữa (trang thì vẫn đúng); lần khôi phục sau tìm lại theo chữ đã lưu. Highlight chỉ có thể
  tô nền, màu chữ, gạch chân — không viền, không bo góc. Bấm vào chữ đã tô lúc **đang ghi** thì trang nhận click, không
  mở bảng sửa.

## Cố ý giữ (không coi là bug)

- **Wait 0 ms chờ 500 ms.** `waitMs` (`shared/wait-ms.js`) đọc `delay || value || 500`, nên `delay: 0` (0 là
  falsy) rơi về mặc định 500 ms — cả phát lại lẫn bản xuất đều vậy. Giữ nguyên để một Wait cũ không đặt thời gian
  vẫn chờ 500 ms như trước; muốn "chờ 0 ms" thật thì phải phân biệt 0 với "không đặt" ở mọi nơi đọc trường này.
- **Listener snapshot của dbtools nhận message từ mọi trang có content script dbtools.** `serveSnapshots`
  (`dbtools/snapstore.js`) phục vụ put / get / remove vào kho snapshot riêng của dbtools (IndexedDB), không kiểm
  người gửi. Cố ý: content script dbtools (trên trang Adminer) cần gọi nó, và kho này là của dbtools — không phải
  dữ liệu scenario của extension, cũng không chạm tới nó.
- **`popup/record` còn một nhóm import vòng 11 module:** `action-form`, `draft`, `form-state`, `preview`,
  `switch-case-builder`, `undo-redo`, `value-memory`, `run/playback-controls`, `scenarios/folders`,
  `scenarios/scenario-actions`, `scenarios/scenario-list`. Đó là các phần UI thật sự gọi lẫn nhau (lưu form → vẽ lại
  preview → cập nhật danh sách scenario); phá tiếp phải đảo thành callback, chỉ chuyển độ phức tạp sang chỗ khác. Các
  nhóm vòng ở `dbtools/`, `sqlcases/ui/` và `run/schedule` ↔ `run/time-picker` có từ trước.

## Giới hạn của Export Code

Chuẩn là phát lại: bản xuất làm khác phát lại là bug. Những chỗ dưới đây chưa làm giống được; tab Actions của cửa sổ
xuất đánh dấu ⚠ Verify hoặc — Skip cho từng bước liên quan, kèm lý do.

- **Bước ghi trong iframe:** Selenium, Playwright, Robot và Java tìm element (cả của Condition) ở trang chính rồi trong
  từng frame, và kiểm Condition trong frame giữ element đó. Bookmarklet chỉ với tới frame cùng origin với trang (bằng
  CSS hoặc XPath, không lồng frame trong frame); frame khác origin thì không (⚠ Verify). Condition kiểu URL ghi trong
  frame: bản xuất kiểm URL của trang chính, phát lại kiểm URL của frame (⚠ Verify). Phát lại với tới frame cùng origin
  với các bước đi qua CDP (xem mục trên).
- **"Choose item #" với danh sách ảo hoá:** bản xuất chỉ chọn trong các item đang hiện, chưa cuộn list như phát lại.
- **Upload File:** bookmarklet không đọc được tệp trên máy nên bỏ qua mọi Upload File, vào `<input type="file">` cũng như
  vào drop zone. Selenium, Playwright, Robot và Java làm được cả hai (drop zone qua một input ẩn làm cầu nối, như phát lại).
- **Switch:** Switch có khối theo biến, mọi case là một dải action của chính scenario (hoặc rỗng), không có "Continue
  at" riêng và không lỗi, được xuất thành `if / elif / else` trên giá trị biến lúc chạy. Các Switch khác — case nhảy
  sang scenario khác, nhảy tới action #N, "Always", có "Continue at" — vẫn bị bỏ qua (cùng cả khối nếu có khối): việc
  đó cần extension.
- **Bookmarklet và Navigate:** mỗi trang cần một lần bấm. Navigate sang trang cùng site (cùng origin) lưu chỗ chạy tiếp
  vào `sessionStorage`, nên lần bấm sau chạy tiếp dù trang đích đã chuyển hướng. Navigate sang site khác thì dừng ở đó
  (`sessionStorage` của site này không sang được site kia). Navigate nằm trong Condition hoặc trong case của Switch vẫn
  tải lại trang và các bước sau nó không chạy. Scenario chỉ có Navigate ở bước đầu giữ cách cũ: bấm lại khi đã ở đúng
  trang; nếu trang đó chuyển hướng sang trang khác của cùng site thì lại mở trang và dừng.
- **Kéo thả trong Selenium, Robot và Java** dùng chuỗi thao tác chuột của WebDriver (ActionChains, `Drag And Drop` của
  SeleniumLibrary, `Actions`); mới kiểm chạy thật trên Edge (e2e `export-run`), chưa kiểm trên Firefox và Safari.
- **Robot với Data file cần hai file:** DataDriver chỉ đọc cột có tiêu đề dạng `${tên}`, nên Download lưu thêm
  `pqa_csv_reader.py` (reader đọc CSV như CSV run) và file đó phải nằm cạnh file `.robot`. Copy Code chỉ chép file
  `.robot`. Trình duyệt có thể hỏi giữ lại file `.py`, như với bản xuất Selenium.
