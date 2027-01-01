/** 2027년 1~6월 일반 직장가입자 급여 모의계산.
 * 4대보험: 국민연금공단·건강보험공단·고용노동부 공식 기준.
 * 원천징수: 현행 근로소득 간이세액표(2026-02-27 개정).
 * 실제 신고 보수, 가입 자격·감면, 상여, 정산 등은 반영하지 않음.
 */
const SalaryCalculator = (() => {
  const RATES = {
    PENSION_RATE: 0.05,
    PENSION_MIN_INCOME: 410000,
    PENSION_MAX_INCOME: 6590000, // 2026.7.1~2027.6.30
    HEALTH_RATE: 0.03595,
    HEALTH_MIN_EMPLOYEE: 10080,
    HEALTH_MAX_EMPLOYEE: 4715790,
    LONGTERM_CARE_RATE: 0.009994 / 0.0719,
    EMPLOYMENT_RATE: 0.01,
    DEFAULT_NON_TAXABLE: 200000
  };
  const floor10 = (n) => Math.floor(Math.max(0, n) / 10 + 1e-9) * 10;
  const table = typeof SalaryWithholdingTable !== 'undefined' ? SalaryWithholdingTable :
    (typeof require === 'function' ? require('./salaryWithholdingTable.js') : null);
  if (!table || table.length !== 647) throw new Error('근로소득 간이세액표를 불러오지 못했습니다.');

  function findTaxRow(monthlyTaxable) {
    const thousand = monthlyTaxable / 1000;
    if (thousand < 770) return null;
    if (thousand >= 10000) return table[table.length - 1];
    let lo = 0, hi = table.length - 2;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const row = table[mid];
      if (thousand < row[0]) hi = mid - 1;
      else if (thousand >= row[1]) lo = mid + 1;
      else return row;
    }
    throw new Error('간이세액표 구간을 찾을 수 없습니다.');
  }

  function withholdingTax(monthlyTaxable, dependents, children, taxRateRatio) {
    const row = findTaxRow(monthlyTaxable);
    if (!row) return 0;
    const family = Math.min(11, Math.max(1, Math.floor(dependents)));
    let tax = row[family + 1];
    if (monthlyTaxable > 10000000) {
      const m = monthlyTaxable;
      if (m <= 14000000) tax += (m - 10000000) * 0.343 + 25000;
      else if (m <= 28000000) tax += 1397000 + (m - 14000000) * 0.3724;
      else if (m <= 30000000) tax += 6610600 + (m - 28000000) * 0.392;
      else if (m <= 45000000) tax += 7394600 + (m - 30000000) * 0.40;
      else if (m <= 87000000) tax += 13394600 + (m - 45000000) * 0.42;
      else tax += 31034600 + (m - 87000000) * 0.45;
    }
    if (dependents > 11) tax -= (row[11] - row[12]) * (dependents - 11);
    const childCredit = children === 1 ? 20830 : children === 2 ? 45830 : children > 2 ? 45830 + (children - 2) * 33330 : 0;
    const amount = floor10(Math.max(0, tax - childCredit) * taxRateRatio);
    return amount < 1000 ? 0 : amount;
  }

  /**
   * 연봉 실수령액 통합 계산 함수
   * @param {Object} options
   * @param {number} options.annualSalary - 세전 연봉 (원)
   * @param {number} [options.nonTaxableMonthly=200000] - 월 비과세액 (기본 식대 20만원)
   * @param {number} [options.dependents=1] - 부양가족 수 (본인 포함, 기본 1)
   * @param {number} [options.children=0] - 8~20세 자녀 수 (기본 0)
   * @param {number} [options.taxRatePercent=100] - 소득세 원천징수율 (80, 100, 120%)
   * @param {boolean} [options.severanceIncluded=false] - 퇴직금 포함 여부
   */
  const calculate = (options) => {
    const rawAnnual = Math.max(0, Number(options.annualSalary) || 0);
    const severanceIncluded = Boolean(options.severanceIncluded);
    
    // 퇴직금 포함인 경우 실제 연간 급여는 13등분
    const divisor = severanceIncluded ? 13 : 12;
    const monthlyGross = Math.floor(rawAnnual / divisor);

    const nonTaxableMonthly = Math.min(monthlyGross, Math.max(0, Number(options.nonTaxableMonthly ?? RATES.DEFAULT_NON_TAXABLE) || 0));
    const dependents = Math.max(1, Math.floor(Number(options.dependents) || 1));
    const children = Math.min(dependents - 1, Math.max(0, Math.floor(Number(options.children) || 0)));
    const taxRateRatio = ([80, 100, 120].includes(Number(options.taxRatePercent)) ? Number(options.taxRatePercent) : 100) / 100;

    // 과세 대상 월 급여
    const monthlyTaxable = Math.max(0, monthlyGross - nonTaxableMonthly);

    // 1. 국민연금 (상/하한선 적용)
    let pensionBase = monthlyTaxable > 0 ? Math.min(RATES.PENSION_MAX_INCOME, Math.max(RATES.PENSION_MIN_INCOME, Math.floor(monthlyTaxable / 1000) * 1000)) : 0;
    const nationalPension = floor10(pensionBase * RATES.PENSION_RATE);

    // 2. 건강보험
    const healthInsurance = monthlyTaxable > 0 ? Math.max(RATES.HEALTH_MIN_EMPLOYEE, Math.min(RATES.HEALTH_MAX_EMPLOYEE, floor10(monthlyTaxable * RATES.HEALTH_RATE))) : 0;

    // 3. 장기요양보험 (건강보험료 × 0.9994 / 7.19)
    const longTermCare = floor10(healthInsurance * RATES.LONGTERM_CARE_RATE);

    // 4. 고용보험 (1.0%)
    const employmentInsurance = floor10(monthlyTaxable * RATES.EMPLOYMENT_RATE);

    // 4대 보험 합계
    const totalSocialInsurance = nationalPension + healthInsurance + longTermCare + employmentInsurance;

    // 5. 근로소득세: 연간 추정공식 대신 현행 간이세액표
    const monthlyIncomeTax = withholdingTax(monthlyTaxable, dependents, children, taxRateRatio);

    // 6. 지방소득세 (근로소득세의 10%)
    const localIncomeTax = floor10(monthlyIncomeTax * 0.1);

    // 총 공제액
    const totalDeductions = totalSocialInsurance + monthlyIncomeTax + localIncomeTax;

    // 월 실수령액
    const monthlyNetSalary = Math.max(0, monthlyGross - totalDeductions);

    // 연간 환산 합계
    const annualNetSalary = monthlyNetSalary * 12;
    const annualTotalDeductions = totalDeductions * 12;

    // 비율 계산 (백분율)
    const netSalaryPercent = monthlyGross > 0 ? ((monthlyNetSalary / monthlyGross) * 100).toFixed(1) : 0;
    const insurancePercent = monthlyGross > 0 ? ((totalSocialInsurance / monthlyGross) * 100).toFixed(1) : 0;
    const taxPercent = monthlyGross > 0 ? (((monthlyIncomeTax + localIncomeTax) / monthlyGross) * 100).toFixed(1) : 0;

    return {
      // 월간
      monthlyGross,
      monthlyTaxable,
      monthlyNetSalary,
      totalDeductions,

      // 공제 상세 (월)
      nationalPension,
      healthInsurance,
      longTermCare,
      employmentInsurance,
      totalSocialInsurance,
      monthlyIncomeTax,
      localIncomeTax,

      // 연간
      annualSalary: rawAnnual,
      annualNetSalary,
      annualTotalDeductions,

      // 비율
      netSalaryPercent: Number(netSalaryPercent),
      insurancePercent: Number(insurancePercent),
      taxPercent: Number(taxPercent),

      // 설정값
      severanceIncluded,
      nonTaxableMonthly,
      dependents,
      children,
      taxRateRatio
    };
  };

  /**
   * 화폐 단위 포맷 (예: 50,000,000)
   */
  const formatWon = (num) => {
    return (Math.round(num) || 0).toLocaleString('ko-KR');
  };

  /**
   * 한글 금액 표기 (예: 5,000만원, 1억 2,000만원)
   */
  const formatKoreanWon = (num) => {
    const val = Math.round(num);
    if (!val || val === 0) return '0원';
    
    const eok = Math.floor(val / 100000000);
    const man = Math.floor((val % 100000000) / 10000);
    const won = val % 10000;

    const parts = [];
    if (eok > 0) parts.push(`${eok}억`);
    if (man > 0) parts.push(`${man.toLocaleString('ko-KR')}만`);
    if (won > 0 && eok === 0 && man === 0) parts.push(`${won}원`);
    else if (parts.length > 0) parts.push('원');

    return parts.join(' ');
  };

  /**
   * 주요 연봉 구간별 사전 데이터 생성 (SEO 표 생성용)
   */
  const generateSalaryTable = (startMillion = 24, endMillion = 120, stepMillion = 5) => {
    const table = [];
    for (let m = startMillion; m <= endMillion; m += stepMillion) {
      const annual = m * 1000000;
      const res = calculate({ annualSalary: annual });
      table.push({
        annual,
        annualLabel: formatKoreanWon(annual),
        monthlyGross: res.monthlyGross,
        monthlyNet: res.monthlyNetSalary,
        totalDeduction: res.totalDeductions,
        insuranceSum: res.totalSocialInsurance,
        taxSum: res.monthlyIncomeTax + res.localIncomeTax
      });
    }
    return table;
  };

  return {
    RATES,
    calculate,
    formatWon,
    formatKoreanWon,
    generateSalaryTable,
    withholdingTax
  };
})();

// Node.js 모듈 및 브라우저 호환
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SalaryCalculator;
}
