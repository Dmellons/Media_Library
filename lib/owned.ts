// lib/owned.ts — the details of something the household owns: what it cost,
// what state it is in and who has it. The same for a copy and for a thing.
// Pure functions, safe to import anywhere.

export const CONDITIONS = { new: "New", mint: "Mint", excellent: "Excellent", good: "Good", fair: "Fair", poor: "Poor" } as const;
export type Condition = keyof typeof CONDITIONS;

export type OwnedDetails = {
    condition: Condition | null;
    purchaseDate: string | null;
    /** As Postgres gives and takes it: "1299.00". */
    purchasePrice: string | null;
    purchaseLocation: string | null;
    lentTo: string | null;
    lentAt: string | null;
    notes: string | null;
};

const words = (form: FormData, name: string, most: number) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim().slice(0, most) || null : null;
};

/** An amount as somebody types it: "1,299", "$1299.50". Null when it is no amount. */
export function readMoney(raw: string | null, most = 999_999.99): string | null {
    const plain = raw?.replace(/[\s,$£€]/g, "") ?? "";
    if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
    return Number(plain) <= most ? Number(plain).toFixed(2) : null;
}

/** A calendar day, or null. */
export const readDay = (raw: string | null) => (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : null);

export function readOwned(form: FormData, today: string): OwnedDetails {
    const condition = words(form, "condition", 20);
    const lentTo = words(form, "lentTo", 80);
    return {
        condition: condition && condition in CONDITIONS ? (condition as Condition) : null,
        purchaseDate: readDay(words(form, "purchaseDate", 10)),
        purchasePrice: readMoney(words(form, "purchasePrice", 20)),
        purchaseLocation: words(form, "purchaseLocation", 120),
        lentTo,
        lentAt: lentTo ? (readDay(words(form, "lentAt", 10)) ?? today) : null,
        notes: words(form, "notes", 2000),
    };
}

const MONEY = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** "1,299", or "1,299.50". Without a sign: a household keeps to one currency. */
export const moneyLabel = (amount: string | number | null) => (amount === null ? null : MONEY.format(Number(amount)).replace(/\.(\d)$/, ".$10"));

/** One line of a spreadsheet file. A cell that a spreadsheet would run as a formula is made plain text. */
export const csvLine = (cells: (string | number | null)[]) =>
    cells
        .map((cell) => {
            const text = String(cell ?? "");
            const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
            return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(",");
