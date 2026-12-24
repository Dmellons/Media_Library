// The fields that say what something cost, what state it is in and who has it.
import { CONDITIONS, type OwnedDetails } from "@/lib/owned";
import { FIELD } from "./ui";

export function OwnedFields({ of, today }: { of: Partial<OwnedDetails>; today: string }) {
  const label = "flex min-w-0 flex-col gap-1 text-sm text-muted";
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Bought on
          <input name="purchaseDate" type="date" max={today} defaultValue={of.purchaseDate ?? ""} className={`${FIELD} min-w-0 appearance-none`} />
        </label>
        <label className={label}>
          Price paid
          <input name="purchasePrice" inputMode="decimal" maxLength={20} defaultValue={of.purchasePrice ?? ""} className={FIELD} />
        </label>
        <label className={label}>
          Bought at
          <input name="purchaseLocation" maxLength={120} defaultValue={of.purchaseLocation ?? ""} className={FIELD} />
        </label>
        <label className={label}>
          Condition
          <select name="condition" defaultValue={of.condition ?? ""} className={FIELD}>
            <option value="">Not said</option>
            {Object.entries(CONDITIONS).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Lent to
          <input name="lentTo" maxLength={80} autoComplete="off" defaultValue={of.lentTo ?? ""} placeholder="Nobody" className={FIELD} />
        </label>
        <label className={label}>
          Lent on
          <input name="lentAt" type="date" max={today} defaultValue={of.lentAt ?? ""} className={`${FIELD} min-w-0 appearance-none`} />
        </label>
      </div>
      <label className={label}>
        Notes
        <textarea name="notes" rows={3} maxLength={2000} defaultValue={of.notes ?? ""} className={`${FIELD} py-3`} />
      </label>
    </>
  );
}
