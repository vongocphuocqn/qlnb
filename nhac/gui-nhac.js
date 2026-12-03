/* ══════════════════════════════════════════════════════════════════════
   BỘ GỬI NHẮC NHỞ TỰ ĐỘNG — App Kanban Khoa Gây mê Hồi sức (03/12/2026)
   Chạy trên GitHub Actions khoảng 10 phút / lần (.github/workflows/nhac-nho.yml).
   Đọc Firebase → gửi thông báo đẩy (Web Push) tới điện thoại / máy tính đã bấm "🔔 Bật nhắc trên máy này".
   1. Hàng đợi  nhacNho/hangDoi  : thông báo Quản lý soạn tay trong app (gửi ngay lượt chạy kế tiếp).
   2. Kanban    _lite/cards      : báo cáo mới, khẩn cấp → Quản lý; được phân công → người được giao;
                                   đổi sang Đang xử lý / Hoàn thành → người báo cáo.
   3. Điểm danh diemDanh/quet    : nhắc quét RA cuối ca (chương trình: sau giờ cấu hình; trực: sau N giờ).
   4. Phiếu chờ xử lý theo thẻ   : phiếu MỚI (nghỉ phép, công tác, nghỉ bù, đổi trực, CNKT, dụng cụ, bàn giao, khẩn cấp) → Quản lý.
   5. Checklist công việc        : việc đến giờ mà chưa tick xong → Quản lý.
   6. Việc riêng – Lịch nhắc     : việc anh tự ghi (lặp ngày / tuần / tháng), nhắc trước + nhắc lại khi chưa Xong.
   8. Các thẻ khác               : Tài sản – Sự cố, Mượn – Trả, Thư viện quy trình, Lịch trực, Báo cáo vệ sinh, Bundle Hồi sức,
                                   Điều động nhân lực (phiếu chờ duyệt), Giấy đề nghị (chờ phản hồi lâu), Sổ đi buồng.
   7. Bản tin tóm tắt            : 06:45 và 16:00 (Kanban, phiếu chờ theo thẻ, Checklist, chưa quét RA) → Quản lý.
   Chỉ người được Quản lý TICK trong "👥 Người nhận" mới nhận nhắc tự động (2, 3).
   Bí mật (GitHub → Settings → Secrets → Actions): FIREBASE_SA (JSON khóa tài khoản dịch vụ), VAPID_PRIVATE.
   ══════════════════════════════════════════════════════════════════════ */
'use strict';
const VAPID_PUBLIC = 'BJsS440PwW5NBUf4Ypr39W2pYoj4hA6tsjP-1W-SvktW_cfwLAPzcrJX3x1vuePIGwGozPM9pOO5BNYztkq1CFQ';
const DB_URL = 'https://kanban-gmhs-gialai-default-rtdb.asia-southeast1.firebasedatabase.app';
const APP_URL = 'https://vongocphuocqn.github.io/qlnb/';
const QL = '__QL__';                       // hộp thư chung của Quản lý
const GIO = 3600000, NGAY = 86400000;

const MAC_DINH = {
  loai: { theMoi: true, khanCap: true, giaoViec: true, trangThai: true, quetRA: true, banTin: true, phieuMoi: true, checklist: true, viecRieng: true,
          suCo: true, muonTra: true, quyTrinh: true, lichTruc: true, veSinh: true, bundle: true, vanBan: true, soDiBuong: true },
  gioRaCT: '17:00',      // nhóm chương trình: chưa quét RA sau giờ này (cùng ngày) → nhắc
  gioRaTruc: 24.5,       // nhóm trực: chưa quét RA sau N giờ kể từ lúc VÀO → nhắc
  gioBanTin: '06:45, 16:00'   // giờ gửi bản tin tóm tắt cho Quản lý (nhiều giờ cách nhau dấu phẩy)
};

function keyTen(n) { return String(n || '').trim().replace(/[.#$\[\]\/]/g, '_'); }
function bd(t) { try { return String(t || '').replace(/Đ/g, 'D').replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); } catch (e) { return String(t || '').toLowerCase(); } }
function p2(n) { return (n < 10 ? '0' : '') + n; }
/* Giờ Việt Nam (UTC+7, không đổi giờ mùa hè) — máy chủ GitHub chạy giờ UTC */
function gioVN(ms) {
  const d = new Date(ms + 7 * GIO);
  const ngay = d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
  return { ngay, hm: p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()), phut: d.getUTCHours() * 60 + d.getUTCMinutes(), dm: p2(d.getUTCDate()) + '/' + p2(d.getUTCMonth() + 1) };
}
function dauNgayVN(ngay) { const [y, m, d] = ngay.split('-').map(Number); return Date.UTC(y, m - 1, d) - 7 * GIO; }
function phutCua(hm, md) { const m = String(hm || md).match(/^(\d{1,2}):(\d{2})$/); return m ? (+m[1]) * 60 + (+m[2]) : phutCua(md, '00:00'); }
function ngan(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
/* Lặp lại giống thẻ Checklist công việc: ngay | hc (T2–T6) | tuan (thu[]) | thang (ngayThang "1, 15, cuoi") | mot (ngay) */
function denHan(v, k) {
  if (!v || v.bat === false || !v.ten) return false;
  if (v.tuNgay && k < v.tuNgay) return false;
  if (v.denNgay && k > v.denNgay) return false;
  const [y, m, d] = k.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (v.lap === 'ngay') return true;
  if (v.lap === 'hc') return t >= 1 && t <= 5;
  if (v.lap === 'tuan') return (v.thu || []).map(Number).indexOf(t) >= 0;
  if (v.lap === 'thang') { const ds = String(v.ngayThang || '').split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean); const cuoi = new Date(Date.UTC(y, m, 0)).getUTCDate() === d; return ds.indexOf(String(d)) >= 0 || (ds.indexOf('cuoi') >= 0 && cuoi) || (ds.indexOf('cuối') >= 0 && cuoi); }
  if (v.lap === 'mot') return v.ngay === k;
  return false;
}
function dmNgay(s) { s = String(s || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(8, 10) + '/' + s.slice(5, 7) : s; }
function khoangNgay(a, b) { return a ? dmNgay(a) + (b && b !== a ? '–' + dmNgay(b) : '') : ''; }
const NHAN_THE = {
  khan: '🚨 Báo cáo khẩn cấp (bàn giao)', treHan: '⏰ Bàn giao trễ > 4 giờ chưa ký nhận', dctd: '🧰 Dụng cụ sau mổ chưa xử lý',
  bg: '📋 Bàn giao Hồi sức chờ hoàn thành', pm: '🏥 Bàn giao Phòng mổ chờ hoàn thành', dt: '🔁 Đổi trực chờ duyệt', np: '🏖 Nghỉ phép chờ duyệt',
  ct: '✈️ Công tác chờ duyệt', nb: '🗓 Nghỉ bù chờ duyệt', cnkt: '🎓 CNKT chờ duyệt', cuoiThang: '📅 Phòng mổ chưa bàn giao cuối tháng',
  btd1224: '⏰ Trực 12/24 chưa bàn giao đúng giờ', btd2424: '⏰ Trực 24/24 chưa bàn giao theo ngày', btdThang: '📆 Bàn giao trực chưa xác nhận tháng',
  bghl: '🧹 Bàn giao hộ lý quá giờ chưa giao', ddnl: '👥 Điều động nhân lực chờ duyệt', bghlThieu: '🧹 Bàn giao hộ lý thiếu cơ số / hư hỏng'
};
const THE_APP = ['cuoiThang', 'btd1224', 'btd2424', 'btdThang', 'bghl', 'bghlThieu'];   // số do app tính, máy đang mở app gửi lên nhacNho/soViecApp
/* Đếm phiếu chờ xử lý giống khung đỏ "Thông báo — Phiếu cần xử lý" trên Trang chủ (notifInit) */
async function demPhieu(doc, now) {
  const it = {}; const them = (k, id, mt) => { (it[k] = it[k] || []).push({ id: String(id), mt }); };
  const lite = async n => (await doc('_lite/' + n)) || (await doc(n)) || {};
  const np = await lite('nghiPhep');
  Object.keys(np).forEach(id => { const r = np[id]; if (r && r.status === 'pending') them(r.type === 'cong-tac' ? 'ct' : 'np', id, (r.person || '') + ' (' + khoangNgay(r.dateFrom, r.dateTo) + ')'); });
  const nb = await lite('nghiBu');
  Object.keys(nb).forEach(id => { const r = nb[id]; if (r && r.status === 'pending') them('nb', id, (r.person || '') + ' (' + ((r.entries || []).map(x => dmNgay(x && x.date)).filter(Boolean).join(', ') || dmNgay(r.date)) + ')'); });
  const dt = (await doc('doiTruc')) || {};
  Object.keys(dt).forEach(id => { const r = dt[id]; if (r && (r.trangThai === 'cho_duyet' || !r.trangThai)) them('dt', id, (r.nguoiDangKy || '') + (r.nguoiNhanThay ? ' → ' + r.nguoiNhanThay : '') + (r.ngayTruc ? ' (' + dmNgay(r.ngayTruc) + ')' : '')); });
  const ck = await lite('cnktEntries');
  Object.keys(ck).forEach(ng => { const o = ck[ng] || {}; Object.keys(o).forEach(id => { const e = o[id]; if (e && (e.trangThai || 'choduyet') === 'choduyet') them('cnkt', ng + '/' + id, (e.person || e.hoTen || ng) + (e.tenHoatDong || e.noiDung ? ': ' + ngan(e.tenHoatDong || e.noiDung, 60) : '')); }); });
  const dc = (await doc('dctdRecords')) || {};
  Object.keys(dc).forEach(id => { const r = dc[id]; if (r && r.status === 'todo') them('dctd', id, ngan([r.boDungCu || r.tenBo || r.bo || '', r.ngay ? dmNgay(r.ngay) : '', r.createdBy || ''].filter(Boolean).join(' · '), 90)); });
  for (const [k, n, ten] of [['bg', 'bgRecords', 'Hồi sức'], ['pm', 'pmRecords', 'Phòng mổ']]) {
    const d = await lite(n);
    Object.keys(d).forEach(ph => { const o = d[ph] || {}; Object.keys(o).forEach(id => { const r = o[id]; if (!r) return;
      if (r.trangThai === 'choduyet') { them(k, ph + '/' + id, ten + ' ' + ph + ' ' + dmNgay(r.ngay) + (r.gio ? ' ' + r.gio : '') + ' — ' + (r.nguoiGiao || '') + (r.nguoiNhan ? ' → ' + r.nguoiNhan : ''));
        const at = r.xacNhanGiao && r.xacNhanGiao.at; if (at && now - new Date(at).getTime() > 4 * GIO) them('treHan', ph + '/' + id, ten + ' ' + ph + ' — giao ' + dmNgay(r.ngay) + ' chưa có người nhận ký'); }
      if (r.baoCaoKhan && r.baoCaoKhan.length) (Array.isArray(r.baoCaoKhan) ? r.baoCaoKhan : Object.values(r.baoCaoKhan)).forEach((l, i) => them('khan', ph + '/' + id + '/' + i, ten + ' ' + ph + ': ' + ngan(typeof l === 'string' ? l : (l && (l.noiDung || l.ten || l.text)) || '', 90)));
    }); });
  }
  const dd = (await doc('dieuDongNhanLuc/phieu')) || {};
  Object.keys(dd).forEach(id => { const r = dd[id]; if (r && r.trangThai === 'Chờ duyệt') them('ddnl', id, (r.soPhieu ? 'Số ' + r.soPhieu + ' · ' : '') + (r.nguoiLap || '') + (r.tuNgay ? ' (' + khoangNgay(r.tuNgay, r.denNgay) + ')' : '')); });
  return it;
}
function noiDungThe(c) { return ngan(c.content || c.todo || c.doing || c.done || '', 140); }

async function chay({ db, webpush, now = Date.now(), log = console.log }) {
  const R = p => db.ref('nhacNho' + (p ? '/' + p : ''));
  const doc = async p => (await db.ref(p).once('value')).val();
  const cfg0 = (await doc('nhacNho/cauHinh')) || {};
  const cfg = Object.assign({}, MAC_DINH, cfg0, { loai: Object.assign({}, MAC_DINH.loai, cfg0.loai || {}) });
  const nguoiNhan = cfg.nguoiNhan || {};
  const thietBi = (await doc('nhacNho/thietBi')) || {};
  const kq = { hangDoi: 0, tuDong: 0, guiMay: 0, loiMay: 0, xoaMay: 0, ghiChu: [] };

  /* tên (không dấu) → khóa người nhận */
  const bdKey = {};
  Object.keys(nguoiNhan).forEach(k => { bdKey[bd(k)] = k; });
  Object.keys(thietBi).forEach(k => { const ds = thietBi[k] || {}; Object.keys(ds).forEach(id => { if (ds[id] && ds[id].ten && !bdKey[bd(ds[id].ten)]) bdKey[bd(ds[id].ten)] = k; }); if (!bdKey[bd(k)]) bdKey[bd(k)] = k; });
  const keyCua = ten => bdKey[bd(ten)] || keyTen(ten);
  const duocNhan = key => !!nguoiNhan[key];

  async function guiMay(keys, msg, chiQL) {
    const dich = [];
    Object.keys(thietBi).forEach(k => {
      const ds = thietBi[k] || {};
      Object.keys(ds).forEach(id => { const tb = ds[id]; if (!tb || !tb.sub) return; if (chiQL ? tb.ql : keys.indexOf(k) >= 0) dich.push({ k, id, tb }); });
    });
    const goi = JSON.stringify({ tieuDe: msg.tieuDe || 'Khoa Gây mê Hồi sức', noiDung: msg.noiDung || '', url: msg.url || './#nhacnho', tag: msg.tag || '' });
    let n = 0;
    for (const d of dich) {
      try {
        await webpush.sendNotification(typeof d.tb.sub === 'string' ? JSON.parse(d.tb.sub) : d.tb.sub, goi, { TTL: 12 * 3600, urgency: 'high' });
        n++; kq.guiMay++;
      } catch (e) {
        const ma = e && e.statusCode;
        if (ma === 404 || ma === 410) { await R('thietBi/' + d.k + '/' + d.id).remove(); d.tb.sub = null; kq.xoaMay++; }   // máy đã tắt nhắc / gỡ app
        else { kq.loiMay++; log('Lỗi gửi', d.k, ma || '', (e && e.body) || (e && e.message) || e); }
      }
    }
    return n;
  }
  async function vaoHop(key, msg) { const r = R('hop/' + key).push(); await r.set(Object.assign({ luc: now, daDoc: false }, msg)); return r.key; }
  async function baoNguoi(ten, msg) { const key = keyCua(ten); if (!duocNhan(key)) return false; await vaoHop(key, msg); await guiMay([key], msg); kq.tuDong++; return true; }
  async function baoQL(msg) { await vaoHop(QL, msg); await guiMay([], msg, true); kq.tuDong++; }

  /* ── 1. Hàng đợi thông báo soạn tay ── */
  const hd = (await doc('nhacNho/hangDoi')) || {};
  for (const id of Object.keys(hd)) {
    const it = hd[id]; if (!it) continue;
    let may = 0, daDoc = 0;
    const den = (Array.isArray(it.den) ? it.den : Object.values(it.den || {})).filter(Boolean);
    if (now - (it.luc || now) < 3 * NGAY) {
      for (const key of den) {
        const hid = (it.hop || {})[key];
        if (hid && (await doc('nhacNho/hop/' + key + '/' + hid + '/daDoc'))) { daDoc++; continue; }   // đã đọc trong app → khỏi đẩy
        may += await guiMay([key], it, key === QL);
      }
    }
    await R('nhatKy/' + id).set({ tieuDe: it.tieuDe || '', noiDung: ngan(it.noiDung, 300), den: den.length, tenDen: ngan(den.join(', '), 400), may, daDoc, luc: it.luc || now, gui: now, nguoiGui: it.nguoiGui || '' });
    await R('hangDoi/' + id).remove();
    kq.hangDoi++;
  }

  /* ── 2. Kanban ── */
  const L = cfg.loai; let theDS = null;
  if (L.theMoi || L.khanCap || L.giaoViec || L.trangThai || L.banTin) {
    let the = await doc('_lite/cards'); if (!the) the = await doc('cards'); the = the || {};
    theDS = []; Object.keys(the).forEach(k => { const c = the[k]; if (c && typeof c === 'object') theDS.push(Object.assign({}, c, { id: String(c.id || k) })); });
  }
  if (theDS && (L.theMoi || L.khanCap || L.giaoViec || L.trangThai)) {
    const cu = await doc('nhacNho/_the');
    const moi = {}; theDS.forEach(c => { moi[c.id] = [c.status || '', bd(c.assignee || ''), c.pri || ''].join('|'); });
    if (!cu) kq.ghiChu.push('Lần đầu: ghi nhận ' + theDS.length + ' thẻ, chưa gửi');
    else {
      const ev = [];
      theDS.forEach(c => {
        const cuS = cu[c.id];
        if (!cuS) {
          if (c.status !== 'done') ev.push({ k: c.pri === 'h' ? 'khan' : 'moi', c });
          if (c.assignee) ev.push({ k: 'giao', c });
          return;
        }
        const [s0, a0, p0] = cuS.split('|');
        if (c.pri === 'h' && p0 !== 'h' && c.status !== 'done') ev.push({ k: 'khan', c });
        if (bd(c.assignee) && bd(c.assignee) !== a0) ev.push({ k: 'giao', c });
        if ((c.status || '') !== s0 && (c.status === 'doing' || c.status === 'done')) ev.push({ k: 'tt', c });
      });
      if (ev.length > 40) {
        await baoQL({ tieuDe: '📋 Kanban có ' + ev.length + ' thay đổi', noiDung: 'Nhiều thẻ thay đổi cùng lúc (nhập/phục hồi dữ liệu?) — mở Kanban để xem.', loai: 'kanban' });
      } else for (const x of ev) {
        const c = x.c, nd = noiDungThe(c), ai = c.person || '';
        if (x.k === 'moi' && L.theMoi) await baoQL({ tieuDe: '📝 Báo cáo mới — ' + ai, noiDung: (c.dept ? '[' + c.dept + '] ' : '') + nd, loai: 'theMoi', tag: 'the' + c.id });
        if (x.k === 'khan' && (L.khanCap || L.theMoi)) await baoQL({ tieuDe: '🔴 KHẨN CẤP — ' + ai, noiDung: (c.dept ? '[' + c.dept + '] ' : '') + nd, loai: 'khanCap', tag: 'the' + c.id });
        if (x.k === 'giao' && L.giaoViec) await baoNguoi(c.assignee, { tieuDe: '📌 Anh/chị được phân công xử lý', noiDung: (ai ? 'Báo cáo của ' + ai + ': ' : '') + nd, loai: 'giaoViec', tag: 'the' + c.id });
        if (x.k === 'tt' && L.trangThai && ai && ai !== 'Quản lý') await baoNguoi(ai, { tieuDe: c.status === 'done' ? '✅ Việc anh/chị báo cáo đã HOÀN THÀNH' : '🔄 Việc anh/chị báo cáo đang được xử lý', noiDung: nd, loai: 'trangThai', tag: 'the' + c.id });
      }
    }
    await R('_the').set(moi);
  }

  /* ── 3. Nhắc quét RA cuối ca ── */
  let tonRA = 0;
  if (L.quetRA || L.banTin) {
    const ngayXet = [0, 1, 2].map(i => gioVN(now - i * NGAY).ngay);
    const buoi = (await doc('diemDanh/buoi')) || {};
    const luot = {};
    for (const bid of Object.keys(buoi)) {
      const b = buoi[bid]; if (!b || b.loai !== 'nhantruc' || ngayXet.indexOf(b.ngay) < 0) continue;
      const q = (await doc('diemDanh/quet/' + bid)) || {};
      Object.keys(q).forEach(k => { const x = q[k]; if (x && x.vao) (luot[bd(x.ten || k)] = luot[bd(x.ten || k)] || []).push({ bid, k, x, b }); });
    }
    const daGui = (await doc('nhacNho/daGui/ra')) || {};
    const ctPhut = phutCua(cfg.gioRaCT, MAC_DINH.gioRaCT), trucGio = Number(cfg.gioRaTruc) > 0 ? Number(cfg.gioRaTruc) : MAC_DINH.gioRaTruc;
    for (const n of Object.keys(luot)) {
      const l = luot[n];
      for (const o of l) {
        const x = o.x;
        if (x.ra || x.gach || x.chiRa || x.raBo || x.raKhai) continue;
        if (l.some(y => y !== o && y.x.vao > x.vao && y.x.vao - x.vao <= 16 * GIO && !y.x.gach && !y.x.chiRa)) continue;   // đã chuyển khu vực
        if (x.nhomDD === 'ct' ? gioVN(x.vao).ngay < gioVN(now).ngay : now - x.vao > 26 * GIO) tonRA++;
        if (!L.quetRA) continue;
        const han = x.nhomDD === 'ct' ? dauNgayVN(gioVN(x.vao).ngay) + ctPhut * 60000 : x.vao + trucGio * GIO;
        if (now < han || now - han > 12 * GIO) continue;
        const dk = keyTen(o.bid + '__' + o.k); if (daGui[dk]) continue;
        const v = gioVN(x.vao);
        await baoNguoi(x.ten || o.k, { tieuDe: '⏹ Anh/chị CHƯA QUÉT RA', noiDung: 'Ca ' + (o.b.ten || 'nhận trực') + ' — VÀO lúc ' + v.hm + ' ngày ' + v.dm + '. Xong ca: quét mã RA ở máy khoa; đã về mà quên quét: báo trưởng tua / Quản lý.', loai: 'quetRA', tag: 'ra' + dk });
        await R('daGui/ra/' + dk).set(now);
      }
    }
    const xoa = {}; Object.keys(daGui).forEach(k => { if (now - daGui[k] > 5 * NGAY) xoa['daGui/ra/' + k] = null; });
    if (Object.keys(xoa).length) await R().update(xoa);
  }

  /* ── 4. Phiếu chờ xử lý theo thẻ ── */
  let phieu = null, soApp = null;
  if (L.phieuMoi || L.banTin) {
    phieu = await demPhieu(doc, now);
    const sa = await doc('nhacNho/soViecApp'); if (sa && sa.c && now - (sa.luc || 0) < 6 * GIO) soApp = sa;
  }
  if (phieu && L.phieuMoi) {
    const cu = await doc('nhacNho/_phieu'); const moi = {}; const ev = [];
    Object.keys(phieu).forEach(k => { moi[k] = {}; phieu[k].forEach(x => { moi[k][keyTen(x.id).replace(/\//g, '_')] = 1; }); });
    if (soApp) moi._app = Object.assign({}, soApp.c);
    if (!cu) kq.ghiChu.push('Lần đầu: ghi nhận phiếu chờ xử lý, chưa gửi');
    else {
      Object.keys(phieu).forEach(k => { if (L['p_' + k] === false) return; phieu[k].forEach(x => { if (!(cu[k] || {})[keyTen(x.id).replace(/\//g, '_')]) ev.push({ t: NHAN_THE[k] || k, mt: x.mt, k }); }); });
      if (soApp && cu._app) THE_APP.forEach(k => { if (L['p_' + k] === false) return; const n = +soApp.c[k] || 0, n0 = +cu._app[k] || 0; if (n > n0) ev.push({ t: NHAN_THE[k], mt: n + ' mục (tăng ' + (n - n0) + ')', k }); });
      if (ev.length > 12) await baoQL({ tieuDe: '🆕 ' + ev.length + ' phiếu mới cần xử lý', noiDung: ev.slice(0, 8).map(x => x.t.replace(/ chờ.*| chưa.*/, '') + ': ' + x.mt).join('\n') + (ev.length > 8 ? '\n…' : ''), loai: 'phieuMoi', tag: 'phieu' });
      else for (const x of ev) await baoQL({ tieuDe: '🆕 ' + x.t, noiDung: x.mt, loai: 'phieuMoi', tag: 'phieu_' + x.k });
    }
    if (!soApp && cu && cu._app) moi._app = cu._app;
    await R('_phieu').set(moi);
  }

  /* ── 5. Checklist công việc (thẻ Checklist) — việc đến giờ chưa tick xong ── */
  const v0 = gioVN(now), homNay = v0.ngay, thang = homNay.slice(0, 7), ngayDD = homNay.slice(8, 10);
  let clCon = null;
  if (L.checklist || L.banTin) {
    const viec = (await doc('lichCongViec/viec')) || {}, kqN = (await doc('lichCongViec/ketQua/' + thang + '/' + ngayDD)) || {}, ps = (await doc('lichCongViec/phatSinh/' + thang + '/' + ngayDD)) || {};
    const ds = [];
    Object.keys(viec).forEach(id => { const v = viec[id]; if (denHan(v, homNay)) ds.push({ id, v, xong: !!(kqN[id] && kqN[id].xong) }); });
    Object.keys(ps).forEach(id => { const x = ps[id]; if (x && x.ten) ds.push({ id: 'ps_' + id, v: x, xong: !!x.xong }); });
    clCon = { tong: ds.length, con: ds.filter(d => !d.xong).length };
    if (L.checklist) {
      const daGuiCL = (await doc('nhacNho/daGui/cl')) || {};
      for (const d of ds) {
        if (d.xong || !d.v.gio) continue; const mo = dauNgayVN(homNay) + phutCua(d.v.gio, '07:00') * 60000;
        if (now < mo || now - mo > 3 * GIO) continue;
        const dk = keyTen(homNay + '__' + d.id); if (daGuiCL[dk]) continue;
        await baoQL({ tieuDe: '✅ Checklist ' + d.v.gio + ' — ' + ngan(d.v.ten, 70), noiDung: (d.v.ghiChu ? ngan(d.v.ghiChu, 120) + '\n' : '') + 'Chưa tick xong. Mở thẻ "Checklist công việc" để làm / tick.', loai: 'checklist', tag: 'cl' + dk, url: './#nhacnho' });
        await R('daGui/cl/' + dk).set(now);
      }
    }
  }

  /* ── 6. Việc riêng – Lịch nhắc ── */
  let vrCon = null;
  if (L.viecRieng) {
    const vr = (await doc('nhacNho/viecRieng')) || {}, daGuiVR = (await doc('nhacNho/daGui/vr')) || {};
    const ngay2 = [homNay, gioVN(now + NGAY).ngay];
    const xongN = {}; for (const k of ngay2) xongN[k] = (await doc('nhacNho/viecRiengXong/' + k)) || {};
    vrCon = 0;
    for (const id of Object.keys(vr)) {
      const v = vr[id]; if (!v) continue;
      for (const k of ngay2) {
        if (!denHan(v, k)) continue;
        const xong = !!xongN[k][id]; if (k === homNay && !xong) vrCon++;
        if (xong) continue;
        const luc = dauNgayVN(k) + phutCua(v.gio, '07:00') * 60000, moc = luc - (Number(v.truoc) || 0) * 60000;
        const msg = { tieuDe: '📌 ' + ngan(v.ten, 80), noiDung: (k === homNay ? 'Hôm nay' : 'Ngày mai ' + dmNgay(k)) + ' lúc ' + (v.gio || '07:00') + (v.ghiChu ? ' — ' + ngan(v.ghiChu, 150) : ''), loai: 'viecRieng', tag: 'vr' + id, url: './#viecrieng' };
        const gui = async m => { const den = Array.isArray(v.den) ? v.den : (v.den && v.den !== 'QL' ? Object.keys(v.den) : null);
          if (!den || !den.length) await baoQL(m); else for (const key of den) { await vaoHop(key, m); await guiMay([key], m, key === QL); kq.tuDong++; } };
        const d1 = keyTen(k + '__' + id + '__1'), d2 = keyTen(k + '__' + id + '__2');
        if (now >= moc && now - moc < 6 * GIO && !daGuiVR[d1]) { await gui(msg); await R('daGui/vr/' + d1).set(now); }
        else if (k === homNay && now >= luc + GIO && now - luc < 8 * GIO && daGuiVR[d1] && !daGuiVR[d2]) {
          await gui(Object.assign({}, msg, { tieuDe: '⏰ Nhắc lại: ' + ngan(v.ten, 70), noiDung: 'Chưa bấm "✓ Xong" — hẹn lúc ' + (v.gio || '07:00') + ' hôm nay.' + (v.ghiChu ? ' ' + ngan(v.ghiChu, 120) : '') }));
          await R('daGui/vr/' + d2).set(now);
        }
      }
    }
  }

  /* ── 8. Các thẻ khác ── */
  const tom = {};   // dòng thêm cho bản tin tóm tắt
  const daGuiX = (await doc('nhacNho/daGui/x')) || {};
  const motLan = async (dk, f) => { dk = keyTen(dk); if (daGuiX[dk]) return; await f(); daGuiX[dk] = now; await R('daGui/x/' + dk).set(now); };
  const phutNay = v0.phut, homQua = gioVN(now - NGAY).ngay, ngayMai = gioVN(now + NGAY).ngay, thu = new Date(dauNgayVN(homNay) + 7 * GIO).getUTCDay();

  // 8a. Tài sản – Sự cố thiết bị (quanLyTaiSan/suCo): sự cố mới, được giao xử lý, quá hạn xử lý
  if (L.suCo || L.banTin) {
    const sc = (await doc('quanLyTaiSan/suCo')) || {}, mo = Object.keys(sc).filter(id => sc[id] && sc[id].tt !== 'xong');
    tom.suCo = mo.length;
    if (L.suCo) {
      const cu = await doc('nhacNho/_suCo'), moi = {};
      mo.forEach(id => { moi[id] = bd(sc[id].phuTrach || '') || '-'; });
      if (cu) for (const id of mo) {
        const r = sc[id], ten = (r.ten || '') + (r.ma ? ' (' + r.ma + ')' : '') + (r.boPhan ? ' — ' + r.boPhan : '');
        if (!cu[id]) await baoQL({ tieuDe: '🛠 Sự cố thiết bị mới — ' + ngan(r.ten || '', 50), noiDung: ten + (r.nguoiBao ? ' · báo: ' + r.nguoiBao : '') + (r.moTa ? '\n' + ngan(r.moTa, 150) : ''), loai: 'suCo', tag: 'sc' + id });
        if (r.phuTrach && bd(r.phuTrach) !== cu[id] && cu[id] !== undefined) await baoNguoi(r.phuTrach, { tieuDe: '🛠 Anh/chị được giao xử lý sự cố', noiDung: ten + (r.hanXL ? '\nHạn: ' + gioVN(r.hanXL).hm + ' ' + gioVN(r.hanXL).dm : ''), loai: 'suCo', tag: 'sc' + id });
        else if (r.phuTrach && !cu[id]) await baoNguoi(r.phuTrach, { tieuDe: '🛠 Anh/chị được giao xử lý sự cố', noiDung: ten, loai: 'suCo', tag: 'sc' + id });
      }
      else kq.ghiChu.push('Lần đầu: ghi nhận ' + mo.length + ' sự cố đang mở');
      for (const id of mo) { const r = sc[id], ten = (r.ten || '') + (r.ma ? ' (' + r.ma + ')' : '') + (r.boPhan ? ' — ' + r.boPhan : '');
        if (r.hanXL && now > r.hanXL && phutNay >= 7 * 60) await motLan('sc_' + homNay + '_' + id, async () => {
          const m = { tieuDe: '⏰ Sự cố QUÁ HẠN xử lý — ' + ngan(r.ten || '', 50), noiDung: ten + '\nHạn ' + gioVN(r.hanXL).hm + ' ' + gioVN(r.hanXL).dm + (r.phuTrach ? ' · phụ trách: ' + r.phuTrach : ''), loai: 'suCo', tag: 'scqh' + id };
          await baoQL(m); if (r.phuTrach) await baoNguoi(r.phuTrach, m); }); }
      await R('_suCo').set(Object.keys(moi).length ? moi : { _: 1 });
    }
  }

  // 8b. Mượn – Trả tài sản: hạn trả ngày mai / quá hạn (từ 08:00)
  if ((L.muonTra || L.banTin) && phutNay >= 8 * 60) {
    const dm = (await doc('quanLyTaiSan/danhMuc')) || {}, dc = (await doc('quanLyTaiSan/dieuChuyen')) || {};
    let qh = 0;
    for (const id of Object.keys(dm)) {
      const t = dm[id]; if (!t || !t.boPhanGoc) continue;
      const m = t.muon || {}, r = dc[t.dcId] || {}, han = String(m.han || r.hanTra || '').slice(0, 10), ai = m.ai || r.nhan || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(han)) continue;
      const ten = (t.ten || '') + (t.ma ? ' (' + t.ma + ')' : '') + ' — ' + (t.boPhanGoc || '') + ' cho ' + (t.boPhan || '') + ' mượn' + (ai ? ', người mượn: ' + ai : '');
      if (han < homNay) qh++;
      if (!L.muonTra) continue;
      if (han === ngayMai) await motLan('mt1_' + id + '_' + han, async () => { const x = { tieuDe: '🔁 Ngày mai đến hạn trả tài sản', noiDung: ten + '\nHạn trả ' + dmNgay(han), loai: 'muonTra', tag: 'mt' + id }; await baoQL(x); if (ai) await baoNguoi(ai, x); });
      if (han < homNay && (Math.round((dauNgayVN(homNay) - dauNgayVN(han)) / NGAY) % 2 === 1)) await motLan('mt2_' + id + '_' + homNay, async () => { const x = { tieuDe: '⛔ Tài sản mượn QUÁ HẠN trả', noiDung: ten + '\nHạn trả ' + dmNgay(han) + ' (quá ' + Math.round((dauNgayVN(homNay) - dauNgayVN(han)) / NGAY) + ' ngày)', loai: 'muonTra', tag: 'mt' + id }; await baoQL(x); if (ai) await baoNguoi(ai, x); });
    }
    tom.muonQH = qh;
  }

  // 8c. Thư viện quy trình: nhân viên chưa đọc / chưa đạt post-test quy trình mới (14 ngày) — 09:00 hằng ngày
  if (L.quyTrinh && phutNay >= 9 * 60 && phutNay < 20 * 60) {
    const tb = (await doc('quyTrinhTB')) || {}, test = (await doc('quyTrinhTest/nv')) || {}, nhom = (await doc('staffGroups')) || {};
    const ds = Object.keys(tb).map(id => Object.assign({ id }, tb[id])).filter(r => r && r.t && r.ten && now - r.t < 14 * NGAY);
    if (ds.length) for (const key of Object.keys(nguoiNhan)) {
      const ten = Object.keys(thietBi[key] || {}).map(i => thietBi[key][i] && thietBi[key][i].ten).filter(Boolean)[0] || key;
      const g = nhom[ten] || nhom[key];
      const con = ds.filter(r => { const ap = Array.isArray(r.ap) ? r.ap : (r.ap ? Object.values(r.ap) : []); if (ap.length && ap.indexOf('ALL') < 0 && g && ap.indexOf(g) < 0) return false; const x = (test[keyTen(ten)] || {})[r.id]; return !(x && +x.ts >= r.t); });
      if (!con.length) continue;
      await motLan('qt_' + homNay + '_' + key, async () => { await vaoHop(key, { tieuDe: '📘 Còn ' + con.length + ' quy trình cần đọc & làm post-test', noiDung: con.slice(0, 5).map(r => '• ' + r.ten).join('\n') + (con.length > 5 ? '\n…' : '') + '\nMở thẻ "Thư viện Quy trình" để đọc và xác nhận.', loai: 'quyTrinh', tag: 'qt', luc: now });
        await guiMay([key], { tieuDe: '📘 Còn ' + con.length + ' quy trình cần đọc & làm post-test', noiDung: con.slice(0, 3).map(r => '• ' + r.ten).join('\n'), tag: 'qt' }); kq.tuDong++; });
    }
  }

  // 8d. Lịch trực khoa: bản lịch mới (7 ngày) mà nhân viên chưa xem — 10:00 hằng ngày
  if (L.lichTruc && phutNay >= 10 * 60 && phutNay < 20 * 60) {
    const lt = (await doc('_lite/lichTruc')) || {}, views = (await doc('lichTrucViews')) || {}, moi = [];
    Object.keys(lt).forEach(th => { const its = (lt[th] || {}).items || {}; Object.keys(its).forEach(id => { const r = its[id]; const t = r && Date.parse(r.uploadedAt || ''); if (t && now - t < 7 * NGAY) moi.push({ th, id, r }); }); });
    if (moi.length) for (const key of Object.keys(nguoiNhan)) {
      const ten = Object.keys(thietBi[key] || {}).map(i => thietBi[key][i] && thietBi[key][i].ten).filter(Boolean)[0] || key, sk = String(ten).replace(/[.#$\/\[\]\s]/g, '_');
      const chua = moi.filter(x => !((views[x.id] || {})[sk]));
      if (!chua.length) continue;
      const thang = [...new Set(chua.map(x => x.th))].map(t => String(t).slice(5, 7) + '/' + String(t).slice(0, 4)).join(', ');
      await motLan('lt_' + homNay + '_' + key, async () => { const m = { tieuDe: '📅 Lịch trực tháng ' + thang + ' có bản mới', noiDung: 'Anh/chị chưa xem lịch trực mới cập nhật. Mở thẻ "Lịch trực khoa" để xem.', loai: 'lichTruc', tag: 'lt' };
        await vaoHop(key, m); await guiMay([key], m); kq.tuDong++; });
    }
  }

  // 8e. Báo cáo vệ sinh lavabo: trước giờ hạn 30′ còn phòng chưa báo + quá hạn
  if (L.veSinh || L.banTin) {
    const c = (await doc('baoCaoVeSinh/cauHinh')) || {};
    const PHONG = (Array.isArray(c.phong) && c.phong.length) ? c.phong : ['201', '204'].map(x => ({ k: 'PM' + x, ten: 'Phòng mổ ' + x, lich: 'tuan' })).concat(['202', '301', '302', '401', '402'].map(x => ({ k: 'PM' + x, ten: 'Phòng mổ ' + x, lich: 'hc' })));
    const nghi = (' ' + String(c.ngayNghi || '').replace(/[,;\n]/g, ' ') + ' '), dmHN = dmNgay(homNay);
    const laNghi = nghi.indexOf(' ' + dmHN + ' ') >= 0 || nghi.indexOf(' ' + dmHN + '/' + homNay.slice(0, 4) + ' ') >= 0;
    const phai = PHONG.filter(p => p && p.k && p.bat !== false && (p.lich === 'tuan' || (thu >= 1 && thu <= 5 && !laNghi)));
    if (phai.length && !(c.batDau && homNay < c.batDau)) {
      const bc = (await doc('baoCaoVeSinh/baoCao/' + homNay)) || {}, chua = phai.filter(p => !bc[p.k]), han = phutCua(c.gioKhoa, '08:00');
      tom.veSinh = phutNay >= han ? chua.length : null;
      if (L.veSinh && chua.length) {
        const ten = chua.map(p => p.ten || p.k).join(', ');
        if (phutNay >= han - 30 && phutNay < han) await motLan('vs1_' + homNay, () => baoQL({ tieuDe: '🧼 Còn ' + chua.length + ' phòng chưa báo cáo vệ sinh lavabo', noiDung: ten + ' — hạn ' + (c.gioKhoa || '08:00') + '.', loai: 'veSinh', tag: 'vs' }));
        if (phutNay >= han + 5 && phutNay < han + 180) await motLan('vs2_' + homNay, () => baoQL({ tieuDe: '⛔ Quá hạn báo cáo vệ sinh lavabo: ' + chua.length + ' phòng', noiDung: ten, loai: 'veSinh', tag: 'vs' }));
      }
    }
  }

  // 8f. Bundle Hồi sức: 3 giờ sau đầu ca còn giường có người bệnh chưa ghi bundle
  if (L.bundle) {
    const c = (await doc('bundleHoiSuc/cauHinh')) || {}, CA = (Array.isArray(c.ca) && c.ca.length) ? c.ca : [{ k: 'ngay', ten: 'Ca ngày', tu: '07:00' }, { k: 'dem', ten: 'Ca đêm', tu: '19:00' }];
    const GI = (Array.isArray(c.giuong) && c.giuong.length) ? c.giuong : Array.from({ length: 10 }, (_, i) => ({ k: 'G' + (i < 9 ? '0' : '') + (i + 1), ten: 'Giường ' + (i + 1) }));
    if (!(c.batDau && homNay < c.batDau)) for (const ca of CA) {
      const mo = phutCua(ca.tu, '07:00') + 180; if (phutNay < mo || phutNay >= mo + 120) continue;
      await motLan('bh_' + homNay + '_' + ca.k, async () => {
        const gi = (await doc('bundleHoiSuc/giuong')) || {}, ghi = (await doc('bundleHoiSuc/ca/' + homNay + '/' + ca.k)) || {};
        const chua = GI.filter(g => g && g.k && (gi[g.k] || {}).bn && !ghi[g.k]);
        if (chua.length) await baoQL({ tieuDe: '🛏 Bundle ' + (ca.ten || ca.k) + ': ' + chua.length + ' giường chưa ghi', noiDung: chua.map(g => g.ten || g.k).join(', ') + ' — mở thẻ "Bundle Hồi sức" để ghi.', loai: 'bundle', tag: 'bh' }); });
    }
  }

  // 8g. Giấy đề nghị: văn bản đã gửi chờ phản hồi quá 7 ngày (nhắc lại ~5 ngày/lần) — từ 08:00 ngày làm việc
  if ((L.vanBan || L.banTin) && phutNay >= 8 * 60 && thu >= 1 && thu <= 5) {
    const vb = (await doc('_lite/dieuDongNhanLuc/vanBanDi')) || (await doc('dieuDongNhanLuc/vanBanDi')) || {};
    const cho = Object.keys(vb).map(id => Object.assign({ id }, vb[id])).filter(v => v && /chờ phản hồi|phản hồi một phần/i.test(String(v.trangThai || '')));
    tom.vanBan = cho.length;
    if (L.vanBan) for (const v of cho) {
      const ng = String(v.ngayGui || v.ngayLap || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(ng)) continue;
      const soNgay = Math.round((dauNgayVN(homNay) - dauNgayVN(ng)) / NGAY); if (soNgay < 7) continue;
      await motLan('vb_' + v.id, () => baoQL({ tieuDe: '📄 Văn bản chờ phản hồi ' + soNgay + ' ngày', noiDung: [v.soVanBan, ngan(v.ten || v.tieuDe || '', 90)].filter(Boolean).join(' — ') + (v.noiNhan ? '\nNơi nhận: ' + ngan(v.noiNhan, 80) : ''), loai: 'vanBan', tag: 'vb' + v.id }));
    }
  }

  // 8h. Sổ đi buồng Điều dưỡng trưởng: ngày làm việc 15:00 chưa ghi
  if (L.soDiBuong && thu >= 1 && thu <= 5 && phutNay >= 15 * 60 && phutNay < 18 * 60) {
    await motLan('sdb_' + homNay, async () => {
      const sd = (await doc('soDiBuong')) || {}; const co = Object.keys(sd).some(id => sd[id] && String(sd[id].ngay || '').slice(0, 10) === homNay);
      if (!co) await baoQL({ tieuDe: '🩺 Hôm nay chưa ghi Sổ đi buồng', noiDung: 'Mở thẻ "Sổ đi buồng Điều dưỡng trưởng" để ghi nhận đi buồng hôm nay.', loai: 'soDiBuong', tag: 'sdb' }); });
  }

  /* ── 7. Bản tin tóm tắt cho Quản lý (06:45, 16:00…) ── */
  if (L.banTin && theDS) {
    const v = gioVN(now);
    const moc = String(cfg.gioBanTin || MAC_DINH.gioBanTin).split(/[,;\s]+/).filter(x => /^\d{1,2}:\d{2}$/.test(x));
    for (const hm of moc) {
      const mo = phutCua(hm, '06:45'), dk = v.ngay + '_' + hm.replace(':', 'h');
      if (v.phut < mo || v.phut >= mo + 120 || (await doc('nhacNho/daGui/banTin/' + dk))) continue;
      const td = theDS.filter(c => c.status === 'todo').length, dg = theDS.filter(c => c.status === 'doing').length, kc = theDS.filter(c => c.pri === 'h' && c.status !== 'done').length;
      const dong = ['📋 Kanban: ' + td + ' chưa xử lý · ' + dg + ' đang xử lý' + (kc ? ' · 🔴 ' + kc + ' khẩn cấp' : '')];
      if (phieu) { const p = Object.keys(NHAN_THE).filter(k => THE_APP.indexOf(k) < 0 && (phieu[k] || []).length).map(k => NHAN_THE[k].replace(/^\S+\s/, '') + ': ' + phieu[k].length); if (p.length) dong.push('🗂 ' + p.join(' · ')); }
      if (soApp) { const p = THE_APP.filter(k => +soApp.c[k] > 0).map(k => NHAN_THE[k].replace(/^\S+\s/, '') + ': ' + soApp.c[k]); if (p.length) dong.push('🏢 ' + p.join(' · ') + ' (số lúc ' + gioVN(soApp.luc).hm + ')'); }
      if (clCon && clCon.tong) dong.push('✅ Checklist hôm nay: còn ' + clCon.con + '/' + clCon.tong + ' việc');
      if (vrCon) dong.push('📌 Việc riêng hôm nay: còn ' + vrCon);
      const kh = []; if (tom.suCo) kh.push('Sự cố thiết bị đang mở: ' + tom.suCo); if (tom.muonQH) kh.push('Tài sản mượn quá hạn: ' + tom.muonQH); if (tom.vanBan) kh.push('Văn bản chờ phản hồi: ' + tom.vanBan); if (tom.veSinh) kh.push('Chưa báo cáo vệ sinh: ' + tom.veSinh + ' phòng');
      if (kh.length) dong.push('🛠 ' + kh.join(' · '));
      dong.push('⏹ ' + (tonRA ? tonRA + ' lượt quá hạn chưa quét RA (3 ngày qua)' : 'Không có lượt tồn chưa quét RA'));
      await baoQL({ tieuDe: (mo < 12 * 60 ? '☀️ Bản tin sáng ' : '🌇 Bản tin chiều ') + v.dm, noiDung: dong.join('\n'), loai: 'banTin', tag: 'bantin' });
      await R('daGui/banTin/' + dk).set(now);
    }
  }
  { const dg = (await doc('nhacNho/daGui')) || {}, xoa = {};
    Object.keys(dg).forEach(nh => { if (nh === 'ra') return; const o = dg[nh] || {}; Object.keys(o).forEach(k => { if (typeof o[k] === 'number' && now - o[k] > 5 * NGAY) xoa['daGui/' + nh + '/' + k] = null; }); });
    const vx = (await doc('nhacNho/viecRiengXong')) || {}; Object.keys(vx).forEach(k => { if (k < gioVN(now - 60 * NGAY).ngay) xoa['viecRiengXong/' + k] = null; });
    if (Object.keys(xoa).length) await R().update(xoa); }

  /* dọn hộp thư > 30 ngày (mỗi người giữ tối đa 60 tin) */
  const hop = (await doc('nhacNho/hop')) || {}; const xoaHop = {};
  Object.keys(hop).forEach(k => { const ds = Object.keys(hop[k] || {}).sort(); ds.forEach((id, i) => { const m = hop[k][id]; if (!m || now - (m.luc || 0) > 30 * NGAY || i < ds.length - 60) xoaHop['hop/' + k + '/' + id] = null; }); });
  if (Object.keys(xoaHop).length) await R().update(xoaHop);

  await R('trangThai').set({ luc: now, kq });
  log('Xong:', JSON.stringify(kq));
  return kq;
}

module.exports = { chay, gioVN, keyTen, bd, denHan, demPhieu, MAC_DINH, VAPID_PUBLIC };

if (require.main === module) {
  (async () => {
    const admin = require('firebase-admin'), webpush = require('web-push');
    if (!process.env.FIREBASE_SA) throw new Error('Thiếu bí mật FIREBASE_SA (GitHub → Settings → Secrets and variables → Actions)');
    if (!process.env.VAPID_PRIVATE) throw new Error('Thiếu bí mật VAPID_PRIVATE');
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)), databaseURL: DB_URL });
    webpush.setVapidDetails(APP_URL, VAPID_PUBLIC, process.env.VAPID_PRIVATE.trim());
    const db = admin.database();
    try { await chay({ db, webpush }); }
    catch (e) { console.error(e); try { await db.ref('nhacNho/trangThai').set({ luc: Date.now(), loi: String((e && e.message) || e).slice(0, 500) }); } catch (x) {} process.exitCode = 1; }
    finally { await admin.app().delete(); }
  })().catch(e => { console.error(e); process.exit(1); });
}
