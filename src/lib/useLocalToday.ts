import { useEffect, useState } from 'react';
import { startOfDay } from './lineAnalytics';

export function useLocalToday(): Date {
  const [today, setToday] = useState(() => startOfDay(new Date()));

  useEffect(() => {
    let timer: number | undefined;

    function refreshToday(): void {
      const now = new Date();
      const day = startOfDay(now);
      setToday((previous) => previous.getTime() === day.getTime() ? previous : day);

      const nextDay = new Date(day);
      nextDay.setDate(nextDay.getDate() + 1);
      nextDay.setHours(0, 0, 0, 0);

      window.clearTimeout(timer);
      timer = window.setTimeout(refreshToday, nextDay.getTime() - now.getTime());
    }

    refreshToday();
    window.addEventListener('focus', refreshToday);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);

  return today;
}
