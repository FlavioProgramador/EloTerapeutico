export function startOfDay(value) {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
}

export function addDays(value, amount) {
    const date = new Date(value);
    date.setDate(date.getDate() + amount);
    return date;
}

/** Início da semana; `weekStartsOn` 0 = domingo, 1 = segunda-feira. */
export function startOfWeek(value, weekStartsOn = 0) {
    const date = startOfDay(value);
    const offset = (date.getDay() - weekStartsOn + 7) % 7;
    date.setDate(date.getDate() - offset);
    return date;
}

export function endOfWeek(value, weekStartsOn = 0) {
    return addDays(startOfWeek(value, weekStartsOn), 6);
}

export function buildMonthDays(value, weekStartsOn = 0) {
    const current = new Date(value);
    const first = new Date(current.getFullYear(), current.getMonth(), 1);
    const gridStart = addDays(first, -((first.getDay() - weekStartsOn + 7) % 7));
    return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

export function isSameDay(left, right) {
    const a = new Date(left);
    const b = new Date(right);
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

export function rangesOverlap(startA, endA, startB, endB) {
    return (
        new Date(startA) < new Date(endB) && new Date(endA) > new Date(startB)
    );
}

export function toDateInput(value) {
    const date = new Date(value);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function periodBounds(value, view, weekStartsOn = 0) {
    const date = new Date(value);
    if (view === "month") {
        return {
            start: new Date(date.getFullYear(), date.getMonth(), 1),
            end: new Date(
                date.getFullYear(),
                date.getMonth() + 1,
                0,
                23,
                59,
                59,
                999,
            ),
        };
    }
    if (view === "week") {
        const start = startOfWeek(date, weekStartsOn);
        const end = endOfWeek(date, weekStartsOn);
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }
    const start = startOfDay(date);
    const end = new Date(start);
    end.setHours(23, 59, 59, 999);
    return { start, end };
}
