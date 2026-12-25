import { UI_COPY, UiLang } from '../i18n';

interface CommandsGuideProps {
  lang: UiLang;
}

const BOT_COMMANDS = [
  {
    cmd: '/start',
    en: 'Shows welcome guide and inline buttons to pick space or underscore format.',
    am: 'የመግቢያ መመሪያ እና የአጻጻፍ ዘይቤ መምረጫ ቁልፎችን ያሳያል።',
  },
  {
    cmd: '/format',
    en: 'Switches between efayda Getawu Desie Reta.pdf and efayda_getawu_desie_reta.pdf styles.',
    am: 'በefayda Getawu Desie Reta.pdf እና efayda_getawu_desie_reta.pdf መካከል ይቀይራል።',
  },
  {
    cmd: '/prefix <text>',
    en: 'Updates the prefix prepended before PDF filenames (default: efayda).',
    am: 'ከPDF ስም በፊት የሚጻፈውን ቃል ይቀይራል (ነባሪ: efayda)።',
  },
  {
    cmd: '/stats',
    en: 'Displays total renamed PDFs across Telegram and the web console.',
    am: 'በTelegram እና በዌብ የተቀየሩ PDF ፋይሎች ብዛትን ያሳያል።',
  },
  {
    cmd: '/help',
    en: 'Displays quick usage instructions in English and Amharic.',
    am: 'አጭር የአጠቃቀም መመሪያ በአማርኛና በእንግሊዝኛ ያሳያል።',
  },
];

export function CommandsGuide({ lang }: CommandsGuideProps) {
  const t = UI_COPY[lang];

  return (
    <section id="commands" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 lg:col-span-7">
        <div className="border-b border-[#F1F5F9] pb-4">
          <h2 className="text-lg font-semibold tracking-tight text-[#111827]">
            {t.commandsTitle}
          </h2>
          <p className="mt-1 text-sm text-[#6B7280]">{t.commandsSubtitle}</p>
        </div>

        <dl className="divide-y divide-[#F1F5F9]">
          {BOT_COMMANDS.map((item) => (
            <div
              key={item.cmd}
              className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-12 sm:items-baseline sm:gap-4"
            >
              <dt className="font-mono text-sm font-medium text-[#0B69C7] sm:col-span-4">
                {item.cmd}
              </dt>
              <dd className="text-sm text-[#4B5563] sm:col-span-8">
                {lang === 'am' ? item.am : item.en}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 lg:col-span-5">
        <div className="border-b border-[#F1F5F9] pb-4">
          <h2 className="text-lg font-semibold tracking-tight text-[#111827]">
            {t.setupStepsTitle}
          </h2>
        </div>

        <div className="mt-4 space-y-5 text-sm">
          <div>
            <h3 className="font-semibold text-[#111827]">{t.setupStep1Title}</h3>
            <p className="mt-1 leading-relaxed text-[#4B5563]">{t.setupStep1Body}</p>
          </div>
          <div>
            <h3 className="font-semibold text-[#111827]">{t.setupStep2Title}</h3>
            <p className="mt-1 leading-relaxed text-[#4B5563]">{t.setupStep2Body}</p>
          </div>
          <div>
            <h3 className="font-semibold text-[#111827]">{t.setupStep3Title}</h3>
            <p className="mt-1 leading-relaxed text-[#4B5563]">{t.setupStep3Body}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
