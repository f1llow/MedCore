const headings = [
  "Основные жалобы",
  "Возможные причины",
  "Уточняющие вопросы",
  "Рекомендуемый специалист",
  "Тревожные признаки",
  "Общие рекомендации",
];

const headingPattern = new RegExp(
  `^[ \t]*(?:#{1,6}[ \t]*)?(?:\\*\\*)?(?:[1-6][.)][ \t]*)?(?:\\*\\*)?(${headings.join("|")})(?:\\*\\*)?[:.]?(?:\\*\\*)?[ \t]*$`,
  "gimu",
);

export default function ConsultationAnalysis({ text }: { text: string }) {
  const cleanText = text.replace(/\r\n/g, "\n").trim();
  const matches = [...cleanText.matchAll(headingPattern)];
  const structured = matches.length === headings.length && matches[0].index === 0 &&
    matches.every((match, index) => match[1].toLowerCase() === headings[index].toLowerCase());

  if (!structured) return <p className="analysis-text">{text}</p>;

  return (
    <dl className="analysis-sections">
      {matches.map((match, index) => (
        <div key={headings[index]}>
          <dt>{headings[index]}</dt>
          <dd className="analysis-text">
            {cleanText.slice(match.index + match[0].length, matches[index + 1]?.index).trim()}
          </dd>
        </div>
      ))}
    </dl>
  );
}
