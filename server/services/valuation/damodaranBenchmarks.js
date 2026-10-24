// Datasets Aswath Damodaran (NYU Stern School of Business, Enero 2026).
// Inmutables y desacoplados del runtime para alimentar los 6 regímenes de valuación DCF.

export const DAMODARAN_META = {
  vintage: 'January 2026',
  source: 'Aswath Damodaran (NYU Stern School of Business)',
  datasets: [
    'wacc.xlsx (Cost of Capital by Sector)',
    'betas.xlsx (Levered and Unlevered Betas by Industry)',
    'margin.xlsx (Operating, Gross, Net and Pre-tax Margins)'
  ],
  updated_at: '2026-01-05',
  risk_free_rate_damodaran: 0.0395, // 3.95% (US 10Y Yield a Enero 2026)
  risk_free_rate_current: 0.0410,   // 4.10% (Valor de mercado actual)
  equity_risk_premium_damodaran: 0.0446, // 4.46% (Implied ERP Damodaran)
  equity_risk_premium_current: 0.0450,   // 4.50% (Base de cálculo app)
  risk_free_rate_usd: 0.0395,
  equity_risk_premium: 0.0446,
  corporate_tax_rate_us: 0.21,
  total_market: {
    firms: 5994, beta: 0.9121, unlevered_beta_cash_adj: 0.7557,
    cost_of_equity: 0.0802, wacc: 0.0696, debt_to_capital: 0.2602,
    gross_margin: 0.3776, operating_margin_pretax: 0.1282, operating_margin_aftertax: 0.1175,
    ebitda_margin: 0.1656, sbc_to_sales: 0.0157, rd_to_sales: 0.0374
  },
  total_market_ex_financials: {
    firms: 4822, beta: 0.9913, unlevered_beta_cash_adj: 0.9010,
    cost_of_equity: 0.0837, wacc: 0.0772, debt_to_capital: 0.1474,
    gross_margin: 0.3439, operating_margin_pretax: 0.1314, operating_margin_aftertax: 0.1220,
    ebitda_margin: 0.1742, sbc_to_sales: 0.0151, rd_to_sales: 0.0414
  }
};

export const DAMODARAN_SECTOR_BENCHMARKS = {
  // 1. FINANCIAL_FINTECH
  bank_money_center: {
    regime: 'FINANCIAL_FINTECH', firms: 15,
    levered_beta: 0.7610, unlevered_beta_cash_adj: 0.4439, avg_unlevered_beta_5y: 0.6771,
    cost_of_equity: 0.0734, wacc: 0.0498, debt_to_capital: 0.6215, effective_tax_rate: 0.1843,
    gross_margin: 1.0000, net_margin: 0.2889, sbc_to_sales: 0.0230
  },
  banks_regional: {
    regime: 'FINANCIAL_FINTECH', firms: 568,
    levered_beta: 0.3985, unlevered_beta_cash_adj: 0.3744, avg_unlevered_beta_5y: 0.4877,
    cost_of_equity: 0.0573, wacc: 0.0498, debt_to_capital: 0.3425, effective_tax_rate: 0.1761,
    gross_margin: 0.9962, net_margin: 0.2749, sbc_to_sales: 0.0160
  },
  brokerage_investment_banking: {
    regime: 'FINANCIAL_FINTECH', firms: 32,
    levered_beta: 1.1715, unlevered_beta_cash_adj: 0.6794, avg_unlevered_beta_5y: 0.6126,
    cost_of_equity: 0.0917, wacc: 0.0608, debt_to_capital: 0.5755, effective_tax_rate: 0.1527,
    gross_margin: 0.5327, net_margin: 0.1445, sbc_to_sales: 0.0251
  },
  financial_svcs_non_bank: {
    regime: 'FINANCIAL_FINTECH', firms: 176,
    levered_beta: 0.9697, unlevered_beta_cash_adj: 0.3277, avg_unlevered_beta_5y: 0.2511,
    cost_of_equity: 0.0827, wacc: 0.0500, debt_to_capital: 0.7313, effective_tax_rate: 0.1206,
    gross_margin: 0.6920, operating_margin_pretax: 0.1848, net_margin: 0.2219, sbc_to_sales: 0.0237
  },
  insurance_general: {
    regime: 'FINANCIAL_FINTECH', firms: 21,
    levered_beta: 0.6720, unlevered_beta_cash_adj: 0.5781, avg_unlevered_beta_5y: 0.7992,
    cost_of_equity: 0.0695, wacc: 0.0634, debt_to_capital: 0.2040, effective_tax_rate: 0.1277,
    gross_margin: 0.4470, operating_margin_pretax: 0.2131, net_margin: 0.1237, sbc_to_sales: 0.0175
  },
  insurance_prop_cas: {
    regime: 'FINANCIAL_FINTECH', firms: 57,
    levered_beta: 0.4841, unlevered_beta_cash_adj: 0.4570, avg_unlevered_beta_5y: 0.6443,
    cost_of_equity: 0.0611, wacc: 0.0578, debt_to_capital: 0.1291, effective_tax_rate: 0.1837,
    gross_margin: 0.3019, operating_margin_pretax: 0.1525, net_margin: 0.1113, sbc_to_sales: 0.0041
  },
  investments_asset_management: {
    regime: 'FINANCIAL_FINTECH', firms: 283,
    levered_beta: 0.6596, unlevered_beta_cash_adj: 0.5881, avg_unlevered_beta_5y: 0.5962,
    cost_of_equity: 0.0689, wacc: 0.0613, debt_to_capital: 0.2464, effective_tax_rate: 0.0353,
    gross_margin: 0.6977, operating_margin_pretax: 0.2550, net_margin: 0.1836, sbc_to_sales: 0.0508
  },

  // 2. CAPEX_GROWTH_TECH & 3. CAPITAL_LIGHT_COMPOUNDER
  software_system_application: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 309,
    levered_beta: 1.2766, unlevered_beta_cash_adj: 1.2482, avg_unlevered_beta_5y: 1.2547,
    cost_of_equity: 0.0964, wacc: 0.0934, debt_to_capital: 0.0528, effective_tax_rate: 0.0551,
    gross_margin: 0.7172, operating_margin_pretax: 0.3298, operating_margin_aftertax: 0.3117,
    ebitda_margin: 0.3593, net_margin: 0.2549, rd_to_sales: 0.1598, sbc_to_sales: 0.0783
  },
  software_internet: {
    regime: 'CAPEX_GROWTH_TECH', firms: 29,
    levered_beta: 1.6887, unlevered_beta_cash_adj: 1.5905, avg_unlevered_beta_5y: 1.4184,
    cost_of_equity: 0.1148, wacc: 0.1066, debt_to_capital: 0.1095, effective_tax_rate: 0.0305,
    gross_margin: 0.6258, operating_margin_pretax: 0.0369, operating_margin_pre_sbc: 0.1855,
    ebitda_margin: 0.0952, net_margin: -0.0093, rd_to_sales: 0.1976, sbc_to_sales: 0.1487
  },
  software_entertainment: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 77,
    levered_beta: 1.0283, unlevered_beta_cash_adj: 1.0207, avg_unlevered_beta_5y: 1.1752,
    cost_of_equity: 0.0854, wacc: 0.0844, debt_to_capital: 0.0200, effective_tax_rate: 0.0529,
    gross_margin: 0.6645, operating_margin_pretax: 0.3385, operating_margin_aftertax: 0.3206,
    ebitda_margin: 0.3490, net_margin: 0.2993, rd_to_sales: 0.1861, sbc_to_sales: 0.0750
  },
  computer_services: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 64,
    levered_beta: 1.0879, unlevered_beta_cash_adj: 0.9617, avg_unlevered_beta_5y: 0.9925,
    cost_of_equity: 0.0880, wacc: 0.0783, debt_to_capital: 0.2006, effective_tax_rate: 0.1053,
    gross_margin: 0.2426, operating_margin_pretax: 0.0741, ebitda_margin: 0.0898, sbc_to_sales: 0.0086
  },
  information_services: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 15,
    levered_beta: 0.9206, unlevered_beta_cash_adj: 0.7564, avg_unlevered_beta_5y: 0.9727,
    cost_of_equity: 0.0806, wacc: 0.0700, debt_to_capital: 0.2491, effective_tax_rate: 0.1816,
    gross_margin: 0.3408, operating_margin_pretax: 0.1189, ebitda_margin: 0.1728, sbc_to_sales: 0.0162
  },
  drugs_pharmaceutical: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 228,
    levered_beta: 0.9828, unlevered_beta_cash_adj: 0.9151, avg_unlevered_beta_5y: 1.0052,
    cost_of_equity: 0.0833, wacc: 0.0785, debt_to_capital: 0.1269, effective_tax_rate: 0.0299,
    gross_margin: 0.7173, operating_margin_pretax: 0.2954, ebitda_margin: 0.3359, rd_to_sales: 0.2094, sbc_to_sales: 0.0171
  },
  drugs_biotechnology: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 496,
    levered_beta: 1.1353, unlevered_beta_cash_adj: 1.0795, avg_unlevered_beta_5y: 1.1022,
    cost_of_equity: 0.0901, wacc: 0.0849, debt_to_capital: 0.1154, effective_tax_rate: 0.0108,
    gross_margin: 0.6078, operating_margin_pretax: 0.0897, ebitda_margin: 0.1538, rd_to_sales: 0.4289, sbc_to_sales: 0.0720
  },
  healthcare_products: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 204,
    levered_beta: 0.9086, unlevered_beta_cash_adj: 0.8569, avg_unlevered_beta_5y: 0.9673,
    cost_of_equity: 0.0800, wacc: 0.0754, debt_to_capital: 0.1134, effective_tax_rate: 0.0485,
    gross_margin: 0.5400, operating_margin_pretax: 0.1534, ebitda_margin: 0.2034, rd_to_sales: 0.0720, sbc_to_sales: 0.0207
  },

  // 4. CYCLICAL_HARDWARE
  semiconductor: {
    regime: 'CYCLICAL_HARDWARE', firms: 66,
    levered_beta: 1.5182, unlevered_beta_cash_adj: 1.5046, avg_unlevered_beta_5y: 1.4189,
    cost_of_equity: 0.1072, wacc: 0.1055, debt_to_capital: 0.0253, effective_tax_rate: 0.0511,
    gross_margin: 0.5897, operating_margin_pretax: 0.3533, ebitda_margin: 0.3677, rd_to_sales: 0.1536, sbc_to_sales: 0.0504
  },
  semiconductor_equip: {
    regime: 'CYCLICAL_HARDWARE', firms: 31,
    levered_beta: 1.3972, unlevered_beta_cash_adj: 1.3917, avg_unlevered_beta_5y: 1.4805,
    cost_of_equity: 0.1018, wacc: 0.0989, debt_to_capital: 0.0464, effective_tax_rate: 0.0996,
    gross_margin: 0.4632, operating_margin_pretax: 0.2617, ebitda_margin: 0.2906, rd_to_sales: 0.1072, sbc_to_sales: 0.0217
  },
  computers_peripherals: {
    regime: 'CYCLICAL_HARDWARE', firms: 36,
    levered_beta: 1.3503, unlevered_beta_cash_adj: 1.3246, avg_unlevered_beta_5y: 1.2041,
    cost_of_equity: 0.0997, wacc: 0.0971, debt_to_capital: 0.0442, effective_tax_rate: 0.0591,
    gross_margin: 0.3836, operating_margin_pretax: 0.2248, ebitda_margin: 0.2532, rd_to_sales: 0.0708, sbc_to_sales: 0.0247
  },
  oil_gas_integrated: {
    regime: 'CYCLICAL_HARDWARE', firms: 4,
    levered_beta: 0.2994, unlevered_beta_cash_adj: 0.2780, avg_unlevered_beta_5y: 0.7150,
    cost_of_equity: 0.0529, wacc: 0.0507, debt_to_capital: 0.1216, effective_tax_rate: 0.2824,
    gross_margin: 0.3608, operating_margin_pretax: 0.1125, ebitda_margin: 0.2167, sbc_to_sales: 0.0031
  },
  oil_gas_ep: {
    regime: 'CYCLICAL_HARDWARE', firms: 142,
    levered_beta: 0.7214, unlevered_beta_cash_adj: 0.5785, avg_unlevered_beta_5y: 0.8825,
    cost_of_equity: 0.0717, wacc: 0.0625, debt_to_capital: 0.2732, effective_tax_rate: 0.0666,
    gross_margin: 0.5719, operating_margin_pretax: 0.2542, ebitda_margin: 0.4321, sbc_to_sales: 0.0090
  },
  metals_mining: {
    regime: 'CYCLICAL_HARDWARE', firms: 73,
    levered_beta: 1.0430, unlevered_beta_cash_adj: 1.0104, avg_unlevered_beta_5y: 1.0455,
    cost_of_equity: 0.0860, wacc: 0.0820, debt_to_capital: 0.0990, effective_tax_rate: 0.0252,
    gross_margin: 0.3468, operating_margin_pretax: 0.2385, ebitda_margin: 0.2936, sbc_to_sales: 0.0051
  },
  steel: {
    regime: 'CYCLICAL_HARDWARE', firms: 19,
    levered_beta: 1.0628, unlevered_beta_cash_adj: 0.9449, avg_unlevered_beta_5y: 1.0360,
    cost_of_equity: 0.0869, wacc: 0.0776, debt_to_capital: 0.1904, effective_tax_rate: 0.0928,
    gross_margin: 0.1225, operating_margin_pretax: 0.0410, ebitda_margin: 0.1058, sbc_to_sales: 0.0040
  },
  chemical_specialty: {
    regime: 'CYCLICAL_HARDWARE', firms: 59,
    levered_beta: 0.9698, unlevered_beta_cash_adj: 0.8245, avg_unlevered_beta_5y: 0.9335,
    cost_of_equity: 0.0828, wacc: 0.0725, debt_to_capital: 0.2301, effective_tax_rate: 0.1368,
    gross_margin: 0.3512, operating_margin_pretax: 0.1217, ebitda_margin: 0.1801, sbc_to_sales: 0.0068
  },
  machinery: {
    regime: 'CYCLICAL_HARDWARE', firms: 105,
    levered_beta: 0.9636, unlevered_beta_cash_adj: 0.8940, avg_unlevered_beta_5y: 1.0172,
    cost_of_equity: 0.0825, wacc: 0.0770, debt_to_capital: 0.1281, effective_tax_rate: 0.1337,
    gross_margin: 0.3747, operating_margin_pretax: 0.1586, ebitda_margin: 0.1962, sbc_to_sales: 0.0092
  },
  aerospace_defense: {
    regime: 'CYCLICAL_HARDWARE', firms: 79,
    levered_beta: 0.9455, unlevered_beta_cash_adj: 0.8694, avg_unlevered_beta_5y: 0.9878,
    cost_of_equity: 0.0817, wacc: 0.0760, debt_to_capital: 0.1347, effective_tax_rate: 0.1158,
    gross_margin: 0.1748, operating_margin_pretax: 0.0865, ebitda_margin: 0.1069, sbc_to_sales: 0.0115
  },
  auto_truck: {
    regime: 'CYCLICAL_HARDWARE', firms: 33,
    levered_beta: 1.4565, unlevered_beta_cash_adj: 1.3082, avg_unlevered_beta_5y: 1.2569,
    cost_of_equity: 0.1045, wacc: 0.0938, debt_to_capital: 0.1645, effective_tax_rate: 0.0374,
    gross_margin: 0.1041, operating_margin_pretax: 0.0232, ebitda_margin: 0.0749, sbc_to_sales: 0.0084
  },
  retail_general: {
    regime: 'CYCLICAL_HARDWARE', firms: 23,
    levered_beta: 0.8052, unlevered_beta_cash_adj: 0.7809, avg_unlevered_beta_5y: 1.0479,
    cost_of_equity: 0.0754, wacc: 0.0727, debt_to_capital: 0.0736, effective_tax_rate: 0.1910,
    gross_margin: 0.3318, operating_margin_pretax: 0.0680, ebitda_margin: 0.1011, sbc_to_sales: 0.0134
  },
  restaurant_dining: {
    regime: 'CYCLICAL_HARDWARE', firms: 64,
    levered_beta: 0.9241, unlevered_beta_cash_adj: 0.7830, avg_unlevered_beta_5y: 1.0342,
    cost_of_equity: 0.0807, wacc: 0.0716, debt_to_capital: 0.2140, effective_tax_rate: 0.0992,
    gross_margin: 0.3224, operating_margin_pretax: 0.1579, ebitda_margin: 0.1947, sbc_to_sales: 0.0137
  },

  // 5. DEFENSIVE_DIVIDEND
  beverage_soft: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 27,
    levered_beta: 0.6415, unlevered_beta_cash_adj: 0.5755, avg_unlevered_beta_5y: 0.8205,
    cost_of_equity: 0.0681, wacc: 0.0633, debt_to_capital: 0.1707, effective_tax_rate: 0.0685,
    gross_margin: 0.5474, operating_margin_pretax: 0.2053, ebitda_margin: 0.2278, sbc_to_sales: 0.0048
  },
  food_processing: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 78,
    levered_beta: 0.6075, unlevered_beta_cash_adj: 0.4694, avg_unlevered_beta_5y: 0.5501,
    cost_of_equity: 0.0666, wacc: 0.0579, debt_to_capital: 0.3043, effective_tax_rate: 0.1037,
    gross_margin: 0.2323, operating_margin_pretax: 0.1063, ebitda_margin: 0.1525, sbc_to_sales: 0.0037
  },
  household_products: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 110,
    levered_beta: 0.8155, unlevered_beta_cash_adj: 0.7411, avg_unlevered_beta_5y: 0.8638,
    cost_of_equity: 0.0759, wacc: 0.0703, debt_to_capital: 0.1536, effective_tax_rate: 0.0650,
    gross_margin: 0.5104, operating_margin_pretax: 0.1862, ebitda_margin: 0.2234, sbc_to_sales: 0.0092
  },
  tobacco: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 10,
    levered_beta: 0.7943, unlevered_beta_cash_adj: 0.6903, avg_unlevered_beta_5y: 1.0234,
    cost_of_equity: 0.0749, wacc: 0.0694, debt_to_capital: 0.1868, effective_tax_rate: 0.1477,
    gross_margin: 0.6431, operating_margin_pretax: 0.4354, ebitda_margin: 0.4222, sbc_to_sales: 0.0050
  },
  retail_grocery_food: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 15,
    levered_beta: 1.1183, unlevered_beta_cash_adj: 0.8484, avg_unlevered_beta_5y: 0.4727,
    cost_of_equity: 0.0894, wacc: 0.0724, debt_to_capital: 0.3419, effective_tax_rate: 0.1222,
    gross_margin: 0.2631, operating_margin_pretax: 0.0229, ebitda_margin: 0.0540, sbc_to_sales: 0.0026
  },
  utility_general: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 14,
    levered_beta: 0.2394, unlevered_beta_cash_adj: 0.1491, avg_unlevered_beta_5y: 0.3530,
    cost_of_equity: 0.0502, wacc: 0.0436, debt_to_capital: 0.4490, effective_tax_rate: 0.1277,
    gross_margin: 0.4418, operating_margin_pretax: 0.2349, ebitda_margin: 0.3492, sbc_to_sales: 0.0035
  },
  power: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 46,
    levered_beta: 0.4824, unlevered_beta_cash_adj: 0.3146, avg_unlevered_beta_5y: 0.4132,
    cost_of_equity: 0.0610, wacc: 0.0501, debt_to_capital: 0.4258, effective_tax_rate: 0.1275,
    gross_margin: 0.4357, operating_margin_pretax: 0.2147, ebitda_margin: 0.3533, sbc_to_sales: 0.0043
  },
  telecom_services: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 39,
    levered_beta: 0.6287, unlevered_beta_cash_adj: 0.3815, avg_unlevered_beta_5y: 0.4589,
    cost_of_equity: 0.0675, wacc: 0.0539, debt_to_capital: 0.4900, effective_tax_rate: 0.0340,
    gross_margin: 0.5882, operating_margin_pretax: 0.2047, ebitda_margin: 0.3470, sbc_to_sales: 0.0058
  },

  // 6. REIT_OR_NON_DCF
  reit_general: {
    regime: 'REIT_OR_NON_DCF', firms: 190,
    levered_beta: 0.6418, unlevered_beta_cash_adj: 0.4005, avg_unlevered_beta_5y: 0.6649,
    cost_of_equity: 0.0681, wacc: 0.0532, debt_to_capital: 0.4579, effective_tax_rate: 0.0158,
    gross_margin: 0.5808, operating_margin_pretax: 0.2464, ebitda_margin: 0.4379, sbc_to_sales: 0.0172
  },
  reit_retail: {
    regime: 'REIT_OR_NON_DCF', firms: 26,
    levered_beta: 0.6207, unlevered_beta_cash_adj: 0.4427, avg_unlevered_beta_5y: 0.8687,
    cost_of_equity: 0.0672, wacc: 0.0557, debt_to_capital: 0.3607, effective_tax_rate: 0.0160,
    gross_margin: 0.7861, operating_margin_pretax: 0.4025, ebitda_margin: 0.6717, sbc_to_sales: 0.0138
  }
};
