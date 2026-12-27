const gistemp = {
  url: 'https://data.giss.nasa.gov/gistemp/',
  title: 'GISS Surface Temperature Analysis (GISTEMP v4)',
  publisher: 'NASA Goddard Institute for Space Studies',
  label: 'GISTEMP',
  kind: 'primary',
  date: '',
  summary: 'NASA combines weather station readings with ocean surface temperatures. Its monthly tables show how far temperatures depart from the 1951–1980 average.',
  links: [],
}

const ncei = {
  url: 'https://www.ncei.noaa.gov/news/global-climate-202413',
  title: 'Assessing the Global Climate in 2024',
  publisher: 'NOAA National Centers for Environmental Information',
  label: 'NOAA NCEI',
  kind: 'primary',
  date: '2025-01-10',
  summary: 'NOAA’s climate scientists measured a 0.10°C rise in global surface temperature from 2023 to 2024. They also found record heat in the upper 2,000 metres of the ocean.',
  links: [],
}

const noaaGlobalTemp = {
  url: 'https://www.ncei.noaa.gov/products/land-based-station/noaa-global-temp',
  title: 'NOAAGlobalTemp',
  publisher: 'NOAA National Centers for Environmental Information',
  label: 'NOAAGlobalTemp',
  kind: 'primary',
  date: '',
  summary: 'NOAA pairs air temperatures over land with water temperatures at the ocean surface. Its monthly and annual records reach back to 1850.',
  links: [],
}

const hadcrut = {
  url: 'https://www.metoffice.gov.uk/hadobs/hadcrut5/',
  title: 'HadCRUT5',
  publisher: 'Met Office Hadley Centre and University of East Anglia',
  label: 'HadCRUT5',
  kind: 'primary',
  date: '',
  summary: 'This monthly temperature record begins in January 1850. Researchers publish two versions so readers can see how estimating temperatures in places with few observations affects the result.',
  links: [],
}

function citation({ url, title }) {
  return { url, title }
}

const nasa = {
  url: 'https://www.nasa.gov/news-release/temperatures-rising-nasa-confirms-2024-warmest-year-on-record/',
  title: 'Temperatures Rising: NASA Confirms 2024 Warmest Year on Record',
  publisher: 'NASA',
  label: 'NASA',
  kind: 'report',
  date: '2025-01-10',
  summary: 'NASA ranked 2024 first in its record dating to 1880. It explains how scientists account for uneven spacing between weather stations and the effects of urban heat.',
  links: [citation(gistemp)],
}

const noaa = {
  url: 'https://www.noaa.gov/news/2024-was-worlds-warmest-year-on-record',
  title: '2024 was the world’s warmest year on record',
  publisher: 'NOAA',
  label: 'NOAA',
  kind: 'report',
  date: '2025-01-10',
  summary: 'NOAA put the global surface temperature 1.29°C above the 20th-century average. Only in 2023 did Antarctic sea ice cover less area on average than in 2024.',
  links: [citation(ncei)],
}

const copernicus = {
  url: 'https://climate.copernicus.eu/global-climate-highlights-2024',
  title: 'Global Climate Highlights 2024',
  publisher: 'Copernicus Climate Change Service',
  label: 'Copernicus',
  kind: 'report',
  date: '2025-01-10',
  summary: 'Copernicus estimates that global surface air temperature averaged 15.10°C in 2024. It compares its ERA5 analysis with five other temperature records, including those from NASA, NOAA and the UK Met Office.',
  links: [gistemp, noaaGlobalTemp, hadcrut].map(citation),
}

function paragraph(text, ...claims) {
  const links = claims.map(([phrase, source]) => {
    const start = text.indexOf(phrase)
    if (start === -1) throw new Error(`Missing citation phrase: ${phrase}`)
    return { ...citation(source), start, end: start + phrase.length }
  })
  return { text, links }
}

export const featured = {
  id: 'climate',
  title: '2024 was the hottest year on record',
  publisher: 'VeriChain',
  date: '2025-01-15',
  category: 'Climate',
  url: '',
  paragraphs: [
    paragraph(
      'In 2024, Earth’s average surface temperature reached a new high. The previous record lasted just a year. NOAA found that 2024 was 0.10°C warmer than 2023.',
      ['Earth’s average surface temperature reached a new high', nasa],
      ['0.10°C warmer than 2023', noaa],
    ),
    paragraph(
      'How do you take the temperature of a planet? NASA starts with readings from tens of thousands of weather stations on land and from ships and buoys at sea. Its scientists account for the fact that some places have far more thermometers than others.',
      ['tens of thousands of weather stations', nasa],
    ),
    paragraph(
      'The heat extended well below the waves. The upper 2,000 metres of the ocean stored a record amount of heat in 2024, according to global measurements dating back to 1958. Around Antarctica, only 2023 saw less sea ice on average.',
      ['stored a record amount of heat', noaa],
    ),
    paragraph(
      'El Niño gave global temperatures a temporary lift by warming the tropical Pacific. Greenhouse gases such as carbon dioxide and methane drive the longer warming trend. The past ten years were the ten warmest on record.',
      ['drive the longer warming trend', nasa],
      ['ten warmest on record', copernicus],
    ),
    paragraph(
      'So has the world passed the 1.5°C mark? Europe’s Copernicus Climate Change Service puts 2024 at 1.60°C above the 1850–1900 average. The Paris Agreement’s 1.5°C goal concerns warming over decades, so a single year can’t settle that question.',
      ['1.60°C above the 1850–1900 average', copernicus],
    ),
  ],
  sources: [nasa, noaa, copernicus, gistemp, ncei, noaaGlobalTemp, hadcrut],
}
