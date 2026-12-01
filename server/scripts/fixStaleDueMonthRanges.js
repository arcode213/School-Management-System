// One-off repair for challans whose stored `dueMonthRange`, `arrearsFromMonth`,
// or `paidUpToMonth` reflects a truncated/mis-inferred start month or year
// (for example, "June 26 to Oct 26" when previousDues spans back to June 2025,
// or "Oct 26 to Nov 26" when previousDues covers April 26 to Oct 26).
//
// Amounts, payments, discounts, and balances are NEVER changed — only the month
// labels so stored records match the resolved values.
//
// Run:  node scripts/fixStaleDueMonthRanges.js          (dry run, no DB writes)
//       node scripts/fixStaleDueMonthRanges.js --apply  (write the changes)

const dotenv = require('dotenv');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../utils/connectDB');
const FeeRecord = require('../models/FeeRecord');
const {
  resolveAccurateDueMonthRange,
  computePaidUpToMonth,
  parseStartMonth,
} = require('../utils/feeMonths');

dotenv.config({ path: path.join(__dirname, '../.env') });

const APPLY = process.argv.includes('--apply');

const run = async () => {
  await connectDB();

  const records = await FeeRecord.find({
    isDeleted: false,
    isOpeningBalance: { $ne: true },
  }).lean();

  let changed = 0;

  for (const doc of records) {
    const updates = {};
    const resolvedRange = resolveAccurateDueMonthRange(doc);
    if (resolvedRange && resolvedRange !== doc.dueMonthRange) {
      updates.dueMonthRange = resolvedRange;
    }

    if ((doc.previousDues || 0) > 0 && resolvedRange && resolvedRange !== 'Previous Arrears') {
      const resolvedStart = parseStartMonth(resolvedRange, doc.feeMonth);
      if (resolvedStart && resolvedStart !== doc.feeMonth && resolvedStart !== doc.arrearsFromMonth) {
        updates.arrearsFromMonth = resolvedStart;
      }
    }

    const monthlyPaid = Math.max(0, (Number(doc.amountPaid) || 0) - (Number(doc.annualPaid) || 0));
    const resolvedPaidUp = computePaidUpToMonth({ ...doc, ...updates }, monthlyPaid);
    if (resolvedPaidUp && resolvedPaidUp !== doc.paidUpToMonth) {
      updates.paidUpToMonth = resolvedPaidUp;
    }

    if (Object.keys(updates).length > 0) {
      changed++;
      console.log(
        `${doc.challanNo} (${doc.feeMonth} ${doc.feeYear}):`,
        {
          from: {
            dueMonthRange: doc.dueMonthRange,
            arrearsFromMonth: doc.arrearsFromMonth,
            paidUpToMonth: doc.paidUpToMonth,
          },
          to: updates,
        }
      );

      if (APPLY) {
        await FeeRecord.updateOne({ _id: doc._id }, { $set: updates });
      }
    }
  }

  console.log(
    APPLY
      ? `Applied fixes to ${changed} challan(s).`
      : `Dry run complete: ${changed} challan(s) would be updated. Re-run with --apply to save.`
  );

  await mongoose.disconnect();
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
