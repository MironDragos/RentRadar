import type { Metadata } from "next";
import { getT } from "../lib/i18n/server";
import type { Lang } from "../lib/i18n";
import { FB_PAGE_URL, TELEGRAM_BOT } from "../lib/links";
import { pageMeta } from "../lib/seo";

/**
 * The privacy policy, also the "Privacy policy URL" and the "User data deletion" link
 * (#stergere) of our Meta app. Keep it true: change it in the same PR as what we store.
 */
type Section = { id?: string; title: string; items: string[] };
type Text = {
  title: string; description: string; updated: string; lead: string; sections: Section[];
  contact: string; facebook: string; bot: string;
};

const TEXT: Record<Lang, Text> = {
  ro: {
    title: "Confidențialitate",
    description: "Ce date păstrează RentRadar pe site, în botul de Telegram și pe pagina de Facebook și cum ceri ștergerea lor.",
    updated: "Actualizat pe 28 decembrie 2026.",
    lead: "RentRadar compară anunțurile imobiliare din Chișinău. Păstrăm doar datele de care avem nevoie ca să funcționeze. Nu le vindem și nu le folosim pentru reclame.",
    sections: [
      {
        title: "Pe site",
        items: [
          "Nu ai nevoie de cont. Anunțurile salvate rămân în browserul tău.",
          "Un cookie ține minte limba aleasă.",
          "Numărăm vizitele cu Vercel Web Analytics, fără cookie-uri. Se notează pagina deschisă, de unde ai venit, țara și tipul de dispozitiv și browser. Vedem doar cifre totale, fără nume.",
          "Când deschizi un anunț dintr-un link distribuit de noi, notăm anunțul, sursa linkului și un cod calculat din browser și adresa IP, ca să nu numărăm de două ori aceeași vizită. Adresa IP nu o păstrăm în baza noastră de date.",
        ],
      },
      {
        title: "În botul de Telegram",
        items: [
          "Păstrăm ID-ul conversației, numele și numele de utilizator din Telegram, limba, căutările și anunțurile urmărite, ca botul să-ți poată răspunde.",
        ],
      },
      {
        title: "Pe pagina de Facebook",
        items: [
          "Aplicația noastră citește comentariile de la postările paginii, ca să răspundem la cereri. Păstrăm textul comentariului și ce am răspuns.",
          "Dacă ne scrii în privat, folosim mesajul doar ca să-ți răspundem.",
          "Unele răspunsuri sunt automate.",
          "Vedem și statisticile paginii, dar ele sunt cifre totale, fără nume.",
        ],
      },
      {
        title: "Cine mai prelucrează datele",
        items: [
          "Site-ul și baza de date sunt găzduite la Vercel și Supabase. Mesajele trec prin Telegram și Meta, după regulile lor.",
        ],
      },
      {
        id: "stergere",
        title: "Cum ceri ștergerea datelor",
        items: [
          "Scrie-ne un mesaj pe pagina de Facebook, cu textul „Șterge datele mele”. Dacă ai folosit botul, spune-ne și numele tău de utilizator din Telegram.",
          "Ștergem datele în cel mult 30 de zile și îți confirmăm în aceeași conversație.",
        ],
      },
    ],
    contact: "Pentru orice întrebare despre date, scrie-ne pe", facebook: "pagina de Facebook", bot: "Botul de Telegram",
  },
  ru: {
    title: "Конфиденциальность",
    description: "Какие данные RentRadar хранит на сайте, в Telegram-боте и на странице в Facebook и как попросить их удалить.",
    updated: "Обновлено 28 декабря 2026 года.",
    lead: "RentRadar сравнивает объявления о недвижимости в Кишинёве. Мы храним только те данные, которые нужны для работы. Мы их не продаём и не используем для рекламы.",
    sections: [
      {
        title: "На сайте",
        items: [
          "Аккаунт не нужен. Сохранённые объявления остаются в вашем браузере.",
          "Файл cookie запоминает выбранный язык.",
          "Мы считаем посещения с помощью Vercel Web Analytics, без файлов cookie. Записываются открытая страница, откуда вы пришли, страна, тип устройства и браузер. Мы видим только общие цифры, без имён.",
          "Когда вы открываете объявление по нашей ссылке, мы записываем объявление, источник ссылки и код, вычисленный из данных браузера и IP-адреса, чтобы не считать один визит дважды. Сам IP-адрес в нашей базе данных не хранится.",
        ],
      },
      {
        title: "В Telegram-боте",
        items: [
          "Мы храним ID чата, имя и имя пользователя в Telegram, язык, запросы и отслеживаемые объявления, чтобы бот мог вам отвечать.",
        ],
      },
      {
        title: "На странице в Facebook",
        items: [
          "Наше приложение читает комментарии к публикациям страницы, чтобы отвечать на запросы. Мы храним текст комментария и свой ответ.",
          "Если вы пишете нам в личные сообщения, мы используем сообщение только для ответа.",
          "Некоторые ответы отправляются автоматически.",
          "Мы видим и статистику страницы, но это общие цифры без имён.",
        ],
      },
      {
        title: "Кто ещё обрабатывает данные",
        items: [
          "Сайт и база данных размещены у Vercel и Supabase. Сообщения проходят через Telegram и Meta по их правилам.",
        ],
      },
      {
        id: "stergere",
        title: "Как попросить удалить данные",
        items: [
          "Напишите нам на странице в Facebook: «Удалите мои данные». Если вы пользовались ботом, укажите и своё имя пользователя в Telegram.",
          "Мы удалим данные в течение 30 дней и подтвердим это в той же переписке.",
        ],
      },
    ],
    contact: "По любым вопросам о данных пишите нам на", facebook: "странице в Facebook", bot: "Telegram-бот",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  const { lang } = await getT();
  const x = TEXT[lang];
  return pageMeta(lang, { title: x.title, description: x.description, path: "/confidentialitate" });
}

export default async function PrivacyPage() {
  const { lang } = await getT();
  const x = TEXT[lang];
  return (
    <main className="mx-auto max-w-3xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-2xl sm:text-3xl">{x.title}</h1>
      <p className="mt-1 text-sm text-ink-3">{x.updated}</p>
      <p className="mt-4 text-ink-2">{x.lead}</p>
      {x.sections.map((s) => (
        <section key={s.title} id={s.id} className="mt-7 scroll-mt-24">
          <h2 className="text-xl">{s.title}</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-ink-2">
            {s.items.map((i) => <li key={i}>{i}</li>)}
          </ul>
        </section>
      ))}
      <p className="mt-8 text-ink-2">
        {x.contact} <a className="underline hover:text-ink" href={FB_PAGE_URL} rel="noopener">{x.facebook}</a>.
        {" "}<a className="underline hover:text-ink" href={TELEGRAM_BOT}>{x.bot}</a>
      </p>
    </main>
  );
}
