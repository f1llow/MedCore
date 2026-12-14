export function dateAt(day: Date, offset = 0, hour = 0): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, hour);
}

export function mondayOf(day: Date): Date {
  return dateAt(day, -((day.getDay() + 6) % 7));
}

export function localInput(date: Date): string {
  const part = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}
