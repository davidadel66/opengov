// Plain-language names and one-line descriptions for Treasury's official categories.
// Keys are Treasury's names, exactly as published. The official name is always shown
// next to these in the source panel, so nothing is hidden by the rewording.
//
// Improvements welcome: keep descriptions factual and neutral. See CONTRIBUTING.md.

export const PLAIN = {
  // Totals
  'Total Receipts': { label: 'Money in', desc: 'Everything the federal government collected: taxes, tariffs, fees, and other receipts.' },
  'Total Outlays': { label: 'Money out', desc: 'Everything the federal government spent, after subtracting fees and other collections that are recorded as negative spending.' },

  // Receipts
  'Individual Income Taxes': { label: 'Individual income taxes', desc: 'Taxes on wages, investment income, and other personal income, after refunds.' },
  'Corporation Income Taxes': { label: 'Corporate income taxes', desc: 'Taxes on company profits, after refunds.' },
  'Social Insurance and Retirement Receipts': { label: 'Payroll taxes', desc: 'Social Security and Medicare taxes on wages, unemployment insurance taxes, and federal employee retirement contributions.' },
  'Excise Taxes': { label: 'Excise taxes', desc: 'Taxes on specific goods and activities, such as fuel, tobacco, alcohol, and air travel.' },
  'Estate and Gift Taxes': { label: 'Estate and gift taxes', desc: 'Taxes on large inheritances and gifts.' },
  'Customs Duties': { label: 'Customs duties (tariffs)', desc: 'Taxes collected on imported goods.' },
  'Miscellaneous Receipts': { label: 'Miscellaneous receipts', desc: 'Federal Reserve earnings paid to the Treasury, plus fees, fines, and penalties.' },

  // Outlays by function
  'Social Security': { label: 'Social Security', desc: 'Retirement, survivor, and disability benefits.' },
  'Medicare': { label: 'Medicare', desc: 'Health insurance for people 65 and older and for some people with disabilities, after premiums.' },
  'Health': { label: 'Health', desc: 'Medicaid, health insurance subsidies, children’s health insurance, medical research, and public health. Medicare is counted separately.' },
  'Net Interest': { label: 'Interest on the debt', desc: 'Interest the government pays on what it has borrowed, minus interest it receives.' },
  'National Defense': { label: 'National defense', desc: 'Military pay, operations, equipment, and research, plus defense-related nuclear programs.' },
  'Income Security': { label: 'Income security', desc: 'Food assistance, Supplemental Security Income, unemployment benefits, refundable tax credits, housing assistance, and federal employee retirement.' },
  'Veterans Benefits and Services': { label: 'Veterans benefits and services', desc: 'Disability payments, health care, and education benefits for veterans.' },
  'Transportation': { label: 'Transportation', desc: 'Highways, public transit, aviation, rail, and shipping.' },
  'Education, Training, Employment, and Social Services': { label: 'Education, training, and social services', desc: 'Aid to schools, student aid, job training, and social services.' },
  'Administration of Justice': { label: 'Administration of justice', desc: 'Federal law enforcement, border enforcement, courts, and prisons.' },
  'International Affairs': { label: 'International affairs', desc: 'Diplomacy, foreign aid, and international security assistance.' },
  'Natural Resources and Environment': { label: 'Natural resources and environment', desc: 'Water projects, public lands, conservation, and pollution control.' },
  'Agriculture': { label: 'Agriculture', desc: 'Farm income support, crop insurance, and agricultural research.' },
  'Community and Regional Development': { label: 'Community and regional development', desc: 'Disaster relief, community development grants, and rural development.' },
  'General Science, Space, and Technology': { label: 'Science, space, and technology', desc: 'NASA, the National Science Foundation, and basic research.' },
  'General Government': { label: 'General government', desc: 'Congress, the White House, tax collection, and central administration.' },
  'Energy': { label: 'Energy', desc: 'Energy supply, research, conservation, and emergency reserves.' },
  'Commerce and Housing Credit': { label: 'Commerce and housing credit', desc: 'Mortgage credit, deposit insurance, the Postal Service, and business support. Negative when fees and repayments collected are larger than spending.' },
  'Undistributed Offsetting Receipts': { label: 'Undistributed offsetting receipts', desc: 'Collections not assigned to any one purpose, such as agencies’ payments toward employee retirement and offshore oil and gas royalties. Recorded as negative spending.' },
};
