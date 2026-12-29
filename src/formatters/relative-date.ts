// Keep Git's rounding as the displayed unit changes. The timestamp stays
// independent of the time at which the report is printed.
function unit(value: number, name: string) {
  return `${value} ${name}${value === 1 ? '' : 's'}`;
}

export function relativeDate(seconds: number) {
  if (seconds < 0) return 'in the future';
  if (seconds < 90) return `${unit(seconds, 'second')} ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${unit(minutes, 'minute')} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${unit(hours, 'hour')} ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${unit(days, 'day')} ago`;
  if (days < 70) return `${unit(Math.round(days / 7), 'week')} ago`;
  if (days < 365) return `${unit(Math.round(days / 30), 'month')} ago`;
  if (days >= 1825)
    return `${unit(Math.floor((days + 183) / 365), 'year')} ago`;

  const months = Math.round((days * 12) / 365);
  const years = unit(Math.floor(months / 12), 'year');
  const rest = months % 12;
  return rest ? `${years}, ${unit(rest, 'month')} ago` : `${years} ago`;
}
