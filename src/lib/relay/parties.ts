/** The 22 parties on the INEC register. Code first, then the party name. */
export const PARTIES: readonly [string, string][] = [
  ["A", "Accord"],
  ["AA", "Action Alliance"],
  ["ADP", "Action Democratic Party"],
  ["APP", "Action Peoples Party"],
  ["AAC", "African Action Congress"],
  ["ADC", "African Democratic Congress"],
  ["APC", "All Progressives Congress"],
  ["APGA", "All Progressives Grand Alliance"],
  ["APM", "Allied Peoples Movement"],
  ["BP", "Boot Party"],
  ["DLA", "Democratic Leadership Alliance"],
  ["LP", "Labour Party"],
  ["NDP", "National Democratic Party"],
  ["NRM", "National Rescue Movement"],
  ["NNPP", "New Nigeria Peoples Party"],
  ["NDC", "Nigeria Democratic Congress"],
  ["PDP", "Peoples Democratic Party"],
  ["PRP", "Peoples Redemption Party"],
  ["SDP", "Social Democratic Party"],
  ["YPP", "Young Progressives Party"],
  ["YP", "Youth Party"],
  ["ZLP", "Zenith Labour Party"],
];

export const PARTY_CODES = new Set(PARTIES.map(([code]) => code));
