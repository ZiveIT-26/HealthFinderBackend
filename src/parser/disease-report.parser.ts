import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const DISTRICTS = {
  kosice_1: 'Okres Košice I',
  kosice_2: 'Okres Košice II',
  kosice_3: 'Okres Košice III',
  kosice_4: 'Okres Košice IV',
  kosice_okolie: 'Okres Košice - okolie',
} as const;

const INDICATORS = {
  ARO: {
    id: 'acute_respiratory_illnesses',
    name: 'Akútne respiračné ochorenia',
    heading: 'Chorobnosť na akútne respiračné ochorenia podľa okresov, krajov a vekových skupín',
  },
  CHPO: {
    id: 'influenza_like_illnesses',
    name: 'Chrípka a chrípke podobné ochorenia',
    heading:
      'Chorobnosť na chrípku a chrípke podobné ochorenia podľa okresov, krajov a vekových skupín',
  },
} as const;

type District = {
  name: (typeof DISTRICTS)[keyof typeof DISTRICTS];
  age_0_5: number;
  age_6_14: number;
  age_15_19: number;
  age_20_59: number;
  age_60_plus: number;
  total_incidence: number;
  comparison_percent: number;
};

type Indicator = {
  source_code: keyof typeof INDICATORS;
  name: (typeof INDICATORS)[keyof typeof INDICATORS]['name'];
  unit: 'cases_per_100000';
  denominator: 'population_under_care_of_reporting_physicians';
  measurement_period: 'calendar_week';
  pdf_start_page: number;
  districts: Record<keyof typeof DISTRICTS, District>;
};

export type WeeklyHealthReport = {
  metadata: {
    source: 'UVZ_SR';
    source_name: {
      sk: string;
      en: string;
    };
    source_language: 'sk';
    report_year: number;
    calendar_week: number;
    geographic_area: 'kosicky_kraj';
    source_url: string;
  };
  indicators: Record<
    (typeof INDICATORS)[keyof typeof INDICATORS]['id'],
    Indicator
  >;
};

export async function parseWeeklyReport(
  pdfData: Uint8Array,
  year: number,
  week: number,
  sourceUrl: string,
): Promise<WeeklyHealthReport> {
  const loadingTask = getDocument({ data: pdfData });
  const document = await loadingTask.promise;

  try {
    const indicators = {} as WeeklyHealthReport['indicators'];

    for (const [sourceCode, config] of Object.entries(INDICATORS) as [
      keyof typeof INDICATORS,
      (typeof INDICATORS)[keyof typeof INDICATORS],
    ][]) {
      const { pageNumber, tableText } = await findTable(
        document,
        config.heading,
      );

      indicators[config.id] = {
        source_code: sourceCode,
        name: config.name,
        unit: 'cases_per_100000',
        denominator: 'population_under_care_of_reporting_physicians',
        measurement_period: 'calendar_week',
        pdf_start_page: pageNumber,
        districts: extractDistricts(tableText),
      };
    }

    return {
      metadata: {
        source: 'UVZ_SR',
        source_name: {
          sk: 'Úrad verejného zdravotníctva Slovenskej republiky',
          en: 'Public Health Authority of the Slovak Republic',
        },
        source_language: 'sk',
        report_year: year,
        calendar_week: week,
        geographic_area: 'kosicky_kraj',
        source_url: sourceUrl,
      },
      indicators,
    };
  } finally {
    await loadingTask.destroy();
  }
}

async function findTable(
  document: Awaited<ReturnType<typeof getDocument>['promise']>,
  heading: string,
): Promise<{ pageNumber: number; tableText: string }> {
  const normalizedHeading = normalize(heading);

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const pageText = await getPageText(page);
    const normalizedPage = normalize(pageText);
    const headingIndex = normalizedPage.indexOf(normalizedHeading);

    if (headingIndex < 0) continue;

    const textParts = [normalizedPage.slice(headingIndex + normalizedHeading.length)];
    for (
      let followingPage = pageNumber + 1;
      followingPage <= document.numPages;
      followingPage += 1
    ) {
      const nextPage = await document.getPage(followingPage);
      textParts.push(await getPageText(nextPage));
    }

    return { pageNumber, tableText: textParts.join(' ') };
  }

  throw new Error(`Could not find table heading in UVZ report: ${heading}`);
}

async function getPageText(page: Awaited<
  ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>
>): Promise<string> {
  const content = await page.getTextContent();
  return content.items
    .map((item) => ('str' in item ? item.str : ''))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize(text: string): string {
  return text.toLocaleLowerCase('sk').replace(/\s+/g, ' ').trim();
}

function extractDistricts(
  tableText: string,
): Record<keyof typeof DISTRICTS, District> {
  const results = {} as Record<keyof typeof DISTRICTS, District>;
  const numberPattern = '(-?\\d+,\\d+)';

  for (const [districtId, names] of Object.entries(DISTRICTS) as [
    keyof typeof DISTRICTS,
    (typeof DISTRICTS)[keyof typeof DISTRICTS],
  ][]) {
    const pattern = new RegExp(
      `${escapeRegExp(names)}\\s+${Array.from({ length: 6 }, () => numberPattern).join('\\s+')}\\s+${numberPattern}%`,
      'i',
    );
    const match = pattern.exec(tableText);

    if (!match) {
      throw new Error(`Could not extract district from UVZ report: ${names}`);
    }

    const values = match.slice(1).map((value) => Number(value.replace(',', '.')));
    results[districtId] = {
      name: names,
      age_0_5: values[0],
      age_6_14: values[1],
      age_15_19: values[2],
      age_20_59: values[3],
      age_60_plus: values[4],
      total_incidence: values[5],
      comparison_percent: values[6],
    };
  }

  return results;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
