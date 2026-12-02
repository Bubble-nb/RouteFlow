/**
 * AI warnings describe missing source fields with schema language such as
 * `null` and `inferred`. Rewrite the common cases as actionable UI copy and
 * remove duplicate notices.
 */
export function friendlyImportWarnings(warnings: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const warning of warnings) {
    const text = warning.trim();
    if (!text) continue;

    let friendly = text;
    if (/未提供日期|日期字段.{0,12}null/i.test(text)) {
      friendly = "原文没有写日期，已先填入一个日期，可在上方调整。";
    } else if (
      /未提供.*(到达时间|停留时间)|(到达时间|停留时间).{0,20}null/i.test(text)
    ) {
      friendly = "原文没有写到达时间、停留时间或交通方式，生成后可在编辑页补充。";
    } else {
      const city = text.match(/城市\s*[“"「]([^”"」]+)[”"」].{0,20}推断/);
      if (city) {
        friendly = `城市「${city[1]}」是根据地点推测的，可在上方修改。`;
      } else {
        friendly = text
          .replace(/[（(]\s*inferred\s*[）)]/gi, "")
          .replace(/字段为\s*null/gi, "未填写")
          .replace(/\s{2,}/g, " ")
          .trim();
      }
    }

    if (friendly && !seen.has(friendly)) {
      seen.add(friendly);
      result.push(friendly);
    }
  }
  return result;
}
