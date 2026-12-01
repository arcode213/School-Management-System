import { COPY_OFFSET_X, DEFAULT_CALIBRATION } from '../utils/challanCalibration';
import { MONTHS, parseStartMonth, resolveAccurateDueMonthRange } from '../utils/feeMonths';
import { useAppContext } from '../context/AppContext';

const fmt = (n) => Number(n || 0).toLocaleString();
const fmtDate = (d) => {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) {
    const [y, m, day] = d.substring(0, 10).split('-');
    return `${day}/${m}/${y}`;
  }
  const dateObj = new Date(d);
  return isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleDateString('en-GB');
};
const monthBefore = (m) => MONTHS[(MONTHS.indexOf(m) + 11) % 12];

const formatCampusDisplay = (name) => {
  if (!name) return '';
  const trimmed = name.trim();
  if (/campus|branch|wing|section/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed} Campus`;
};

// Accepts the fee object from either getFee (fee.student.*) or the getFees
// aggregate (fee.studentInfo.*) and returns a flat shape.
const normalize = (fee, campuses = [], currentCampusId = null) => {
  const s = (fee.student && typeof fee.student === 'object' && (fee.student.fullName || fee.student.name))
    ? fee.student
    : (fee.studentInfo && typeof fee.studentInfo === 'object')
      ? fee.studentInfo
      : (fee.student && typeof fee.student === 'object')
        ? fee.student
        : {};

  // Current month net charges (this month only — arrears handled separately).
  const currentAmount =
    (fee.tuitionFee || 0) + (fee.examFee || 0) + (fee.transportFee || 0) +
    (fee.miscFee || 0) + (fee.lateFine || 0) - (fee.discount || 0);

  // Arrears = dues carried in from earlier unpaid months. The months they cover are
  // recorded on the challan when it is generated (arrearsFromMonth/arrearsToMonth),
  // so the printed period is exactly the period that was billed.
  const arrearsAmount = fee.previousDues || 0;
  const arrearsOnly = currentAmount === 0 && arrearsAmount > 0;
  let arrearsLabel = 'Arrears';
  if (arrearsAmount > 0) {
    let start = null;
    let end = null;

    const resolvedRange = fee.isOpeningBalance ? fee.dueMonthRange : resolveAccurateDueMonthRange(fee);
    const resolvedStart = resolvedRange && resolvedRange !== 'Previous Arrears'
      ? parseStartMonth(resolvedRange, fee.feeMonth)
      : null;

    if (MONTHS.includes(fee.arrearsFromMonth)) {
      start = (!fee.isOpeningBalance && resolvedStart && resolvedStart !== fee.feeMonth)
        ? resolvedStart
        : fee.arrearsFromMonth;
      end = MONTHS.includes(fee.arrearsToMonth) ? fee.arrearsToMonth : start;
    } else if (MONTHS.includes(fee.feeMonth)) {
      const inferredStart = parseStartMonth(resolvedRange, fee.feeMonth);
      if (inferredStart && (arrearsOnly || inferredStart !== fee.feeMonth)) {
        start = inferredStart;
        end = arrearsOnly ? fee.feeMonth : monthBefore(fee.feeMonth);
      }
    }

    if (start) arrearsLabel = `Arrears (${start === end ? start : `${start} - ${end}`})`;
  }

  // Annual fee is its own bucket, kept apart from the recurring monthly charges so
  // the current-year and carried-forward annual amounts print as separate lines.
  const annualAmount = fee.annualFee || 0;
  const prevAnnualAmount = fee.previousAnnualDues || 0;

  const total = currentAmount + arrearsAmount + annualAmount + prevAnnualAmount;

  const studentName = s.fullName || s.name || '';
  const fatherName = s.fatherName || '';
  const className = s.class || s.className || fee.academicInfo?.className || '';
  const section = s.section || fee.academicInfo?.section || '';

  // Multi-tier fallback ladder to guarantee campus name is found
  let rawCampusName =
    fee.campusName ||
    (typeof fee.campus === 'object' && fee.campus?.name ? fee.campus.name : null) ||
    (typeof fee.campusInfo === 'object' && fee.campusInfo?.name ? fee.campusInfo.name : null) ||
    (typeof fee.studentAcademicRecord?.campus === 'object' && fee.studentAcademicRecord?.campus?.name ? fee.studentAcademicRecord.campus.name : null) ||
    (typeof fee.academicInfo?.campus === 'object' && fee.academicInfo?.campus?.name ? fee.academicInfo.campus.name : null) ||
    (typeof fee.student?.currentCampus === 'object' && fee.student?.currentCampus?.name ? fee.student.currentCampus.name : null) ||
    (typeof fee.studentInfo?.currentCampus === 'object' && fee.studentInfo?.currentCampus?.name ? fee.studentInfo.currentCampus.name : null);

  if (!rawCampusName && Array.isArray(campuses) && campuses.length > 0) {
    const rawCampusId =
      (typeof fee.campus === 'string' ? fee.campus : fee.campus?._id) ||
      (typeof fee.studentAcademicRecord?.campus === 'string' ? fee.studentAcademicRecord.campus : fee.studentAcademicRecord?.campus?._id) ||
      (typeof fee.academicInfo?.campus === 'string' ? fee.academicInfo.campus : fee.academicInfo?.campus?._id) ||
      (typeof fee.student?.currentCampus === 'string' ? fee.student.currentCampus : fee.student?.currentCampus?._id) ||
      (typeof fee.studentInfo?.currentCampus === 'string' ? fee.studentInfo.currentCampus : fee.studentInfo?.currentCampus?._id);

    if (rawCampusId) {
      const match = campuses.find((c) => String(c._id) === String(rawCampusId));
      if (match?.name) rawCampusName = match.name;
    }
  }

  // Fallback to active campus in session / context
  if (!rawCampusName && currentCampusId && Array.isArray(campuses) && campuses.length > 0) {
    const activeMatch = campuses.find((c) => String(c._id) === String(currentCampusId));
    if (activeMatch?.name) rawCampusName = activeMatch.name;
  }

  // Fallback to localStorage sms_campus
  if (!rawCampusName && Array.isArray(campuses) && campuses.length > 0) {
    try {
      const storedCampusId = localStorage.getItem('sms_campus');
      if (storedCampusId) {
        const match = campuses.find((c) => String(c._id) === String(storedCampusId));
        if (match?.name) rawCampusName = match.name;
      }
    } catch {}
  }

  // Fallback to single or first campus setup
  if (!rawCampusName && Array.isArray(campuses) && campuses.length > 0 && campuses[0]?.name) {
    rawCampusName = campuses[0].name;
  }

  // Fallback to stored user campus
  if (!rawCampusName) {
    try {
      const storedUser = JSON.parse(localStorage.getItem('sms_user') || '{}');
      if (storedUser?.campus?.name) {
        rawCampusName = storedUser.campus.name;
      } else if (storedUser?.campusName) {
        rawCampusName = storedUser.campusName;
      }
    } catch {}
  }

  const campusName = formatCampusDisplay(rawCampusName);

  return {
    campusName,
    challanNo: fee.challanNo,
    issueDate: fmtDate(fee.issueDate),
    dueDate: fmtDate(fee.dueDate),
    studentName,
    fatherName,
    className,
    section,
    month: fee.dueMonthRange && (fee.dueMonthRange.includes('-') || fee.dueMonthRange.toLowerCase().includes('to') || /\d/.test(fee.dueMonthRange))
      ? fee.dueMonthRange
      : `${fee.dueMonthRange || fee.feeMonth} ${fee.feeYear}`,

    // Fee summary. Only the current-month line and the total always print; the
    // arrears and annual lines appear only when there is an amount for them.
    currentLabel: `${fee.feeMonth} ${fee.feeYear}`,
    currentAmount,

    hasArrears: arrearsAmount > 0,
    arrearsLabel,
    arrearsAmount,

    hasAnnual: annualAmount > 0,
    annualLabel: 'Annual Fee',
    annualAmount,

    hasPrevAnnual: prevAnnualAmount > 0,
    prevAnnualLabel: 'Previous Annual Fee',
    prevAnnualAmount,

    total,
  };
};

// One printed copy (left = Student, right = School). `dx` shifts the right copy.
function Copy({ d, dx, fontMm, calib, onDragUpdate }) {
  const at = (x, y) => ({ position: 'absolute', left: `${x + dx}%`, top: `${y}%` });
  const textStyle = (align, isCampus) => ({
    fontSize: isCampus ? `${fontMm * 1.15}mm` : `${fontMm}mm`,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    transform: align === 'right' 
      ? 'translate(-100%, -50%)' 
      : align === 'center' 
        ? 'translate(-50%, -50%)' 
        : 'translate(0, -50%)',
    textAlign: align || 'left',
    fontWeight: isCampus ? 800 : 600,
    color: '#000',
    letterSpacing: isCampus ? '0.04em' : 'normal',
    textTransform: isCampus ? 'uppercase' : 'none',
  });

  const fieldMap = calib?.fieldMap || DEFAULT_CALIBRATION.fieldMap;

  const Field = ({ k, value, isCampus = false }) => {
    const f = fieldMap[k];
    if (!f) return null;

    const isDraggable = onDragUpdate && dx === 0;
    const displayValue = value || (isDraggable && isCampus ? '(Campus Name)' : '');
    if (!displayValue && !isDraggable) return null;

    const handlePointerDown = (e) => {
      if (!isDraggable) return;
      e.stopPropagation();
      e.preventDefault();

      let startX = e.clientX;
      let startY = e.clientY;
      let currentX = f.x;
      let currentY = f.y;

      const sheet = e.currentTarget.closest('.challan-sheet');
      if (!sheet) return;
      const rect = sheet.getBoundingClientRect();
      const sheetWidthPx = rect.width;
      const sheetHeightPx = rect.height;

      const onPointerMove = (moveEv) => {
        const pctX = ((moveEv.clientX - startX) / sheetWidthPx) * 100;
        const pctY = ((moveEv.clientY - startY) / sheetHeightPx) * 100;
        onDragUpdate('field', k, currentX + pctX, currentY + pctY);
      };

      const onPointerUp = (upEv) => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        const pctX = ((upEv.clientX - startX) / sheetWidthPx) * 100;
        const pctY = ((upEv.clientY - startY) / sheetHeightPx) * 100;
        onDragUpdate('field', k, currentX + pctX, currentY + pctY, true);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    };

    return (
      <span 
        onPointerDown={handlePointerDown}
        style={{ 
          ...at(f.x, f.y), 
          ...textStyle(f.align, isCampus),
          cursor: isDraggable ? 'move' : 'default',
          outline: isDraggable ? '1px dotted rgba(59, 130, 246, 0.5)' : 'none',
          padding: isDraggable ? '2px' : '0',
          background: isDraggable ? 'rgba(255, 255, 255, 0.6)' : 'transparent',
          zIndex: isDraggable ? 10 : 1,
        }}
        title={isDraggable ? `Drag to move ${k}` : undefined}
      >
        {displayValue}
      </span>
    );
  };

  return (
    <>
      <Field k="campusName" value={d.campusName} isCampus />
      <Field k="challanNo" value={d.challanNo} />
      <Field k="issueDate" value={d.issueDate} />
      <Field k="studentName" value={d.studentName} />
      <Field k="fatherName" value={d.fatherName} />
      <Field k="className" value={d.className} />
      <Field k="section" value={d.section} />
      <Field k="dueDate" value={d.dueDate} />
      <Field k="month" value={d.month} />

      {/* Fee summary — current month fee, previous arrears, current annual fee,
          previous annual fee, then the total. Each label and amount is an
          independently draggable field (see fieldMap in challanCalibration). */}
      <Field k="sumCurrentLabel" value={d.currentLabel} />
      <Field k="sumCurrentAmount" value={fmt(d.currentAmount)} />
      {d.hasArrears && <Field k="sumArrearsLabel" value={d.arrearsLabel} />}
      {d.hasArrears && <Field k="sumArrearsAmount" value={fmt(d.arrearsAmount)} />}
      {d.hasAnnual && <Field k="sumAnnualLabel" value={d.annualLabel} />}
      {d.hasAnnual && <Field k="sumAnnualAmount" value={fmt(d.annualAmount)} />}
      {d.hasPrevAnnual && <Field k="sumPrevAnnualLabel" value={d.prevAnnualLabel} />}
      {d.hasPrevAnnual && <Field k="sumPrevAnnualAmount" value={fmt(d.prevAnnualAmount)} />}
      <Field k="sumTotalLabel" value="Total" />
      <Field k="sumTotalAmount" value={fmt(d.total)} />
    </>
  );
}

// Renders one full challan sheet (both copies) sized to the physical paper.
export default function ChallanOverlay({ fee, calib, showBackground = false, onDragUpdate }) {
  if (!fee) return null;
  const appContext = useAppContext?.() || {};
  const campuses = appContext.campuses || [];
  const currentCampus = appContext.currentCampus || null;
  const d = normalize(fee, campuses, currentCampus);
  // Base text size scales with the sheet width; user can fine-tune via fontScale.
  const fontMm = ((calib.paperWidth * 0.024) * (calib.fontScale || 100)) / 100;

  return (
    <div
      className="challan-sheet"
      style={{
        position: 'relative',
        width: `${calib.paperWidth}mm`,
        height: `${calib.paperHeight}mm`,
        background: '#fff',
        overflow: 'hidden',
        userSelect: onDragUpdate ? 'none' : 'auto', // prevent text selection during drag
      }}
    >
      {showBackground && (
        <img
          src="/challan.jpeg"
          alt="challan form"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', pointerEvents: 'none' }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `translate(${calib.offsetX}mm, ${calib.offsetY}mm) scale(${(calib.scale || 100) / 100})`,
          transformOrigin: 'top left',
        }}
      >
        <Copy d={d} dx={0} fontMm={fontMm} calib={calib} onDragUpdate={onDragUpdate} />
        <Copy d={d} dx={COPY_OFFSET_X} fontMm={fontMm} calib={calib} onDragUpdate={onDragUpdate} />
      </div>
    </div>
  );
}
