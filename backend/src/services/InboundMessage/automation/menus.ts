/**
 * Textos e regras puras da automação de entrada (2b). Sem banco e sem envio: testáveis direto.
 * Modo texto apenas: botões e listas do legado são código morto (a UI só oferece texto).
 */

export const LRM = "‎";

export interface MenuOptionLike {
  option: string;
  title: string;
}

export interface ScheduleLike {
  weekdayEn?: string;
  startTime?: string | null;
  endTime?: string | null;
}

/** Menu de filas da conexão: saudação + lista numerada (1..n). Sem o "#" (o legado não mostra). */
export const queueMenuText = (greeting: string, queueNames: string[]): string => {
  let options = "";
  queueNames.forEach((name, index) => {
    options += `*[ ${index + 1} ]* - ${name}\n`;
  });
  return `${LRM}${greeting}\n\n${options}`;
};

/**
 * Menu de um nível do chatbot. Raiz: opções + "# Menu inicial". Filho: opções + "0 Menu anterior" +
 * "# Menu inicial". A opção sem filhos mostra a mensagem dela e o mesmo rodapé (como o legado).
 */
export const chatbotMenuText = (
  message: string,
  options: MenuOptionLike[],
  opts: { isRoot: boolean }
): string => {
  let text = "";
  options.forEach(o => {
    text += `*[ ${o.option} ]* - ${o.title}\n`;
  });
  if (!opts.isRoot) text += `\n*[ 0 ]* - Menu anterior`;
  text += `\n*[ # ]* - Menu inicial`;
  return `${LRM}${message}\n\n${text}`;
};

/**
 * Horário de atendimento da fila para o dia da semana de `now`. Retorna o schedule do dia (com
 * início e fim preenchidos) ou null. Mesma regra do legado (startTime/endTime não vazios).
 */
export const scheduleOfDay = (schedules: unknown, now: { format: (f: string) => string }): ScheduleLike | null => {
  if (!Array.isArray(schedules) || schedules.length === 0) return null;
  const weekday = now.format("dddd").toLowerCase();
  const found = (schedules as ScheduleLike[]).find(
    s =>
      s?.weekdayEn === weekday &&
      s.startTime !== "" &&
      s.startTime !== null &&
      s.startTime !== undefined &&
      s.endTime !== "" &&
      s.endTime !== null &&
      s.endTime !== undefined
  );
  return found ?? null;
};

/** Minutos desde 00:00 de "HH:mm"; NaN se inválido. */
const toMinutes = (hhmm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
};

/** true se `nowMinutes` está fora de [start, end]. Horário inválido: não está fora (não bloqueia). */
export const isOutsideWindow = (startHHmm: string, endHHmm: string, nowMinutes: number): boolean => {
  const start = toMinutes(startHHmm);
  const end = toMinutes(endHHmm);
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  return nowMinutes < start || nowMinutes > end;
};

/**
 * Mensagem de fora do expediente da FILA, ou null. Exige mensagem preenchida e horário do dia.
 */
export const queueOutOfHoursMessage = (
  queue: { outOfHoursMessage?: string | null; schedules?: unknown } | null | undefined,
  now: { format: (f: string) => string; hours: () => number; minutes: () => number; seconds: () => number }
): string | null => {
  if (!queue) return null;
  const message = queue.outOfHoursMessage;
  if (message === null || message === undefined || message === "") return null;
  const schedule = scheduleOfDay(queue.schedules, now);
  if (!schedule) return null;
  // fração de minuto: 18:00:30 é depois de 18:00 (mesma comparação do moment do legado)
  const nowMinutes = now.hours() * 60 + now.minutes() + now.seconds() / 60;
  return isOutsideWindow(String(schedule.startTime), String(schedule.endTime), nowMinutes) ? message : null;
};
