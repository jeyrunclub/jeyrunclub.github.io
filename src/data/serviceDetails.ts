import type { fa } from './services';
import type { Lang } from '../i18n/nav';

type Detail = {
  heading: string;
  question: string;
  answer: string;
  faq: [string, string][];
  guide: [string, string];
  contact: string;
};

export const details: Record<Lang, Record<typeof fa[number]['slug'], Detail>> = {
  fa: {
    'group-running': {
      heading: 'کلاس گروهی دویدن در تهران',
      question: 'اولین جلسه کجا با تیم بدوم؟',
      answer: 'اگر تازه شروع کرده‌ای، در تقویم دنبال یک جلسه‌ی دوی سبک بگرد. مثلاً در هفته‌ی نمونه، یکشنبه در پارک یاس فاطمی آرام می‌دویم و شنبه در پیست کشوری روی سرعت کار می‌کنیم. برای انتخاب گروه، به سالار بگو این روزها چند دقیقه می‌توانی راحت بدوی.',
      faq: [
        ['اگر از بقیه کندتر باشم چه؟', 'دونده‌ها بر اساس سرعت تقسیم می‌شوند. برای شروع لازم نیست رکورد مسابقه داشته باشی.'],
        ['ساعت و محل قرار ثابت است؟', 'بیشتر تمرین‌ها ساعت ۶ صبح شروع می‌شوند. برای بعضی مسیرهای کوهستانی ساعت ۵:۳۰ راه می‌افتیم. زمان و نقطه‌ی دقیق قرار را قبل از آمدن در واتساپ چک کن.'],
      ],
      guide: ['masirhaye-tehran', 'مسیرهای دویدن در تهران'],
      contact: 'روزهایی که می‌توانی همراه تیم بدوی و تجربه‌ی اخیرت را برای سالار بفرست.',
    },
    'private-coaching': {
      heading: 'مربی خصوصی دویدن در تهران',
      question: 'سالار در جلسه‌ی خصوصی چه چیزی را بررسی می‌کند؟',
      answer: 'مثلاً اگر آخر تمرین سرعتت افت می‌کند، می‌توانی زمان هر کیلومتر را با سالار مرور کنی. در تمرین حضوری هم سالار نحوه‌ی دویدنت را می‌بیند و همان‌جا برای اصلاح تکنیک بازخورد می‌دهد. برنامه‌ی هفته بر اساس هدف و فرصتی که برای تمرین داری تنظیم می‌شود.',
      faq: [
        ['برای مسابقه‌ی مشخص هم می‌توانم تمرین کنم؟', 'بله. تاریخ و مسافت مسابقه را همراه نتیجه‌ی آخرین دو یا مسابقه‌ات بفرست.'],
        ['اگر تهران نیستم چه کنم؟', 'برای دریافت برنامه و پیگیری هفتگی از راه دور، مربیگری آنلاین را انتخاب کن.'],
      ],
      guide: ['zonhaye-zaraban', 'آشنایی با محدوده‌های ضربان قلب'],
      contact: 'هدفت و یک نمونه از تمرین‌های اخیرت را بفرست. اگر از استراوا استفاده می‌کنی، لینک همان تمرین را هم بفرست.',
    },
    'online-coaching': {
      heading: 'مربی آنلاین دویدن و برنامه‌ی هفتگی اختصاصی',
      question: 'برنامه چطور با هفته‌ی من هماهنگ می‌شود؟',
      answer: 'بگو کدام روزها وقت داری، کجا می‌دوی و برای چه هدفی تمرین می‌کنی. مثلاً اگر فقط جمعه‌ها فرصت دوی طولانی داری، از همان ابتدا این را با سالار در میان بگذار. در پایان هفته توضیح بده کدام جلسه‌ها را انجام دادی و کدام تمرین سخت‌تر از انتظارت بود.',
      faq: [
        ['از خارج ایران هم می‌توانم عضو شوم؟', 'بله، برنامه را از راه دور می‌گیری و از طریق واتساپ با سالار در تماس هستی.'],
        ['اگر برنامه‌ی کاری‌ام عوض شد چه کنم؟', 'تغییر روزهای آزاد و جلسه‌های از دست رفته را پیام بده تا در تنظیم برنامه‌ی هفته‌ی بعد در نظر گرفته شوند.'],
      ],
      guide: ['davidan-zone-2', 'دوی آسان و زون دو'],
      contact: 'محل زندگی، تعداد روزهای آزاد و مجموع مسافت هفته‌ی گذشته را بنویس.',
    },
    'trail-running': {
      heading: 'تریل رانینگ اطراف تهران و اردوهای دماوند',
      question: 'کدام مسیر برای تجربه‌ی من مناسب است؟',
      answer: 'در تقویم نمونه، سه‌شنبه‌ها در درکه صعود سبک داریم و پنج‌شنبه‌ها برای دوی طولانی کوهستان به گردنه‌ی قوچک می‌رویم. برای مقایسه‌ی دو مسیر، علاوه بر مسافت، مدت حضور در کوه و میزان صعود قبلی‌ات را با مربی در میان بگذار.',
      faq: [
        ['برای شروع باید سابقه‌ی صعود دماوند داشته باشم؟', 'تمرین‌های محلی و اردوی صعود برنامه‌های جداگانه دارند. اگر اولین تجربه‌ی تریل توست، درباره‌ی یک مسیر کوتاه‌تر با سالار صحبت کن.'],
        ['چطور از برنامه‌ی اردو باخبر شوم؟', 'زمان، مسیر و تجهیزات لازم برای هر اردو را پیش از ثبت‌نام از تیم بپرس. برنامه با توجه به شرایط جوی تغییر می‌کند.'],
      ],
      guide: ['tamrin-ertefa', 'تمرین در ارتفاع'],
      contact: 'نام آخرین مسیری که رفتی، مدت پیمایش و هدف بعدی‌ات را برای سالار بنویس.',
    },
    'marathon-training': {
      heading: 'برنامه تمرینی ماراتن و آمادگی مسابقه',
      question: 'برنامه از کجا شروع می‌شود؟',
      answer: 'تاریخ مسابقه، مسافت هفتگی و طولانی‌ترین دوی اخیرت را کنار هم بگذار. سالار با این اطلاعات و زمان باقی‌مانده تا مسابقه، تمرین‌ها را برای هدفت تنظیم می‌کند. برای اولین ماراتن شاید هدفت عبور از خط پایان باشد. برای رکورد بهتر، زمان مسابقه‌ی قبلی هم به انتخاب سرعت کمک می‌کند.',
      faq: [
        ['دوره چند هفته است؟', 'دوره‌ها معمولاً ۸ تا ۱۶ هفته‌اند. پیش از انتخاب مسابقه، زمان لازم برای آمادگی را با مربی بررسی کن.'],
        ['برای مسافت کوتاه‌تر هم برنامه دارید؟', 'بله، برای ۵ کیلومتر، ۱۰ کیلومتر و نیمه‌ماراتن هم برنامه و استراتژی روز مسابقه داریم.'],
      ],
      guide: ['avvalin-maraton', 'راهنمای اولین ماراتن'],
      contact: 'نام و تاریخ مسابقه، مسافت و رکورد یا هدف مورد نظرت را بفرست.',
    },
  },
  en: {
    'group-running': {
      heading: 'Group running classes in Tehran',
      question: 'Which run should I join first?',
      answer: 'Look for an easy run on the calendar if you’re new to the team. In a typical week, Sunday at Yas Fatemi Park is an easy session, while Saturday at Keshvari Stadium is about speed. Tell Salar how long you can run comfortably so he can suggest a pace group.',
      faq: [
        ['What if I’m slower than the others?', 'We split into groups by pace. You can join without a race time or a personal best.'],
        ['Do we always meet at the same time?', 'Most sessions start at 6 AM. Some mountain runs start at 5:30 AM. Confirm the exact meeting point and time on WhatsApp before you set out.'],
      ],
      guide: ['tehran-running-routes', 'Where to run in Tehran'],
      contact: 'Tell Salar which mornings you can join and what your last run was like.',
    },
    'private-coaching': {
      heading: 'Private running coaching in Tehran',
      question: 'What does Salar look for in a session?',
      answer: 'If you tend to slow down towards the end of a run, bring your kilometre splits to review with Salar. He can watch you run, give you feedback on your technique and build a weekly plan around the time you have available.',
      faq: [
        ['Can I work towards a specific race?', 'Yes. Share the distance and date along with a recent race result or training run.'],
        ['What if I live outside Tehran?', 'Choose online coaching for a weekly plan and remote support from Salar.'],
      ],
      guide: ['heart-rate-zones', 'Understanding heart rate zones'],
      contact: 'Send your goal and a recent workout. If you use Strava, include the activity link.',
    },
    'online-coaching': {
      heading: 'Online running coaching and weekly plans',
      question: 'How does the plan fit my week?',
      answer: 'Start with the days you have available, the terrain near home and the goal you have in mind. If Friday is your only window for a long run, tell Salar up front. At the end of the week, share what you completed and which workouts felt harder than expected.',
      faq: [
        ['Can I train from outside Iran?', 'Yes. You can receive the plan remotely and talk to Salar on WhatsApp.'],
        ['What if my work schedule changes?', 'Send your new availability and any missed sessions so Salar can take them into account for the next weekly update.'],
      ],
      guide: ['zone-2-easy-runs', 'Easy runs and Zone 2'],
      contact: 'Include your location, available training days and total distance from last week.',
    },
    'trail-running': {
      heading: 'Trail running near Tehran and Damavand camps',
      question: 'Which trail suits my experience?',
      answer: 'A typical Tuesday at Darakeh involves a light climb. Thursday at Qouchak Pass is a longer mountain run. When comparing those outings, tell Salar how much time you’ve spent on trails and how much elevation you gained on your last run, alongside the distance.',
      faq: [
        ['Do I need summit experience to start?', 'Local trail sessions and summit camps are separate programs. Ask about a shorter local route if this is your first trail run.'],
        ['How do I plan for a camp?', 'Ask the team for dates, the route and the equipment list before signing up. Weather can change the schedule.'],
      ],
      guide: ['altitude-training', 'Training at altitude'],
      contact: 'Share your most recent route, how long it took and where you want to go next.',
    },
    'marathon-training': {
      heading: 'Marathon training and race preparation',
      question: 'Where does the plan start?',
      answer: 'Bring your race date, weekly mileage and longest recent run. Salar uses those details to plan the weeks leading up to race day. Finishing might be the goal for your first marathon. If you’re chasing a personal best, your last race time helps guide the pacing discussion.',
      faq: [
        ['How long is a training block?', 'Programs typically run for 8 to 16 weeks. Check how much preparation you need with Salar before committing to a date.'],
        ['Can I prepare for a shorter race?', 'Yes. Training plans and race-day pacing are also available for 5K, 10K and half marathon distances.'],
      ],
      guide: ['first-marathon', 'Your first marathon'],
      contact: 'Send the event name, date, distance and your target time or finishing goal.',
    },
  },
};
