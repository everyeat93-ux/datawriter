/**
 * 2026·2027 대한민국 실업급여(구직급여) 모의 계산 모듈
 * 고용보험법 제46조(구직급여일액), 제50조(소정급여일수) 반영
 * datawriter.co.kr
 */

const UnemploymentCalculator = (() => {
  const won = (n) => Math.round(n || 0);

  // 2026년 고용보험 법정 기준 상수
  const CONSTANTS = {
    // 1일 구직급여 상한액: 68,100원
    MAX_DAILY_BENEFIT: 68100,

    // 2026년 최저시급 기반 하한액 (최저임금의 80% × 1일 8시간)
    // 2026 최저임금 기준 1일 하한액: 66,048원 (10,320원 × 80% × 8시간)
    MIN_DAILY_BENEFIT: 66048,

    // 구직급여 지급 비율: 평균임금의 60%
    BENEFIT_RATE: 0.60,
  };

  const RATES = {
    2026: { minPerHour: 8256, maxCents: 6810000 },
    2027: { minPerHour: 8560, maxCents: 7056864 }
  };
  const parseYear = (value) => {
    const year = Number(value);
    if (!Object.prototype.hasOwnProperty.call(RATES, year)) throw new RangeError('2026년 또는 2027년 이직연도를 선택하세요.');
    return year;
  };
  const parseWorkingHours = (value) => {
    const hours = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    if (!Number.isInteger(hours) || hours < 1 || hours > 8) throw new RangeError('1일 소정근로시간은 1~8 범주를 선택해야 합니다.');
    return hours;
  };

  /**
   * 소정급여일수 매트릭스 계산 (연령 및 고용보험 가입기간 기준)
   * @param {number} age - 퇴사 시점 만 나이
   * @param {string} periodKey - 고용보험 가입기간 ('under1', '1to3', '3to5', '5to10', 'over10')
   * @param {boolean} [isDisabled=false] - 장애인 여부
   * @returns {number} 지급일수 (120일 ~ 270일)
   */
  const calcBenefitDays = (age, periodKey, isDisabled = false) => {
    const isSeniorOrDisabled = age >= 50 || isDisabled;

    const table = {
      under1: { normal: 120, senior: 120 },   // 1년 미만
      '1to3': { normal: 150, senior: 180 },   // 1년 이상 ~ 3년 미만
      '3to5': { normal: 180, senior: 210 },   // 3년 이상 ~ 5년 미만
      '5to10': { normal: 210, senior: 240 },  // 5년 이상 ~ 10년 미만
      over10: { normal: 240, senior: 270 },   // 10년 이상
    };

    const row = table[periodKey] || table['1to3'];
    return isSeniorOrDisabled ? row.senior : row.normal;
  };

  /**
   * 1일 구직급여 수급액 계산 (상/하한선 적용)
   * @param {number} monthlyAvgWage - 퇴직 전 3개월 월 평균임금 (원)
   * @param {number} [dailyWorkingHours=8] - 1일 소정근로시간 (기본 8시간)
   */
  const calcDailyBenefit = (monthlyAvgWage, dailyWorkingHours = 8, separationYear = 2026) => {
    const hours = parseWorkingHours(dailyWorkingHours);
    const year = parseYear(separationYear);
    const rates = RATES[year];
    const monthly = Math.max(0, Number(monthlyAvgWage) || 0);
    const avgDailyWage = monthly / 30;
    // 월급 / 30 × 60% × 100 = 월급 × 2; 원 미만 보존.
    const calculatedCents = Math.round(monthly * 2);
    const minCents = rates.minPerHour * hours * 100;
    const boundedCents = Math.min(rates.maxCents, Math.max(minCents, calculatedCents));
    const payableCents = year === 2026 ? Math.round(boundedCents / 100) * 100 : boundedCents;
    return {
      avgDailyWage: won(avgDailyWage),
      rawBenefit: won(calculatedCents / 100),
      dailyBenefit: Math.floor(payableCents / 100),
      dailyBenefitCents: payableCents,
      isCapped: calculatedCents >= rates.maxCents,
      isFloor: calculatedCents <= minCents,
      minBenefit: minCents / 100,
      maxBenefit: Math.floor(rates.maxCents / 100)
    };
  };

  /**
   * 실업급여 통합 계산
   * @param {Object} params
   * @param {number} params.monthlyWage - 퇴직 전 3개월 월 기본급+수당 평균
   * @param {number} params.age - 퇴사 당시 만 나이
   * @param {string} params.insuredPeriod - 고용보험 가입기간 키
   * @param {number} [params.dailyWorkingHours=8] - 1일 근무시간
   * @param {boolean} [params.isDisabled=false] - 장애인 여부
   */
  const calculate = (params) => {
    const age = Number(params.age) || 35;
    const hours = parseWorkingHours(params.dailyWorkingHours === undefined ? 8 : params.dailyWorkingHours);
    const separationYear = parseYear(params.separationYear === undefined ? 2026 : params.separationYear);
    const periodKey = params.insuredPeriod || '1to3';
    const isDisabled = Boolean(params.isDisabled);

    const benefitDays = calcBenefitDays(age, periodKey, isDisabled);
    const dailyInfo = calcDailyBenefit(params.monthlyWage, hours, separationYear);

    // 총 예상 수급액
    const totalBenefit = Math.floor(dailyInfo.dailyBenefitCents * benefitDays / 100);

    // 월 환산액 (30일 기준)
    const monthlyBenefit = Math.floor(dailyInfo.dailyBenefitCents * 30 / 100);

    // 수급 기간 (개월 수)
    const months = (benefitDays / 30).toFixed(1);

    return {
      age,
      separationYear,
      maxBenefit: dailyInfo.maxBenefit,
      dailyWorkingHours: hours,
      benefitDays,
      months,
      dailyBenefit: dailyInfo.dailyBenefit,
      monthlyBenefit,
      totalBenefit,
      avgDailyWage: dailyInfo.avgDailyWage,
      isCapped: dailyInfo.isCapped,
      isFloor: dailyInfo.isFloor
    };
  };

  const formatWon = (n) => (Math.round(n) || 0).toLocaleString('ko-KR');

  const formatKoreanWon = (n) => {
    const v = Math.round(n);
    if (!v || v === 0) return '0원';
    const eok = Math.floor(v / 100000000);
    const man = Math.floor((v % 100000000) / 10000);
    const parts = [];
    if (eok > 0) parts.push(`${eok}억`);
    if (man > 0) parts.push(`${man.toLocaleString('ko-KR')}만`);
    if (parts.length > 0) parts.push('원');
    return parts.join(' ');
  };

  return {
    CONSTANTS,
    calcBenefitDays,
    calcDailyBenefit,
    calculate,
    formatWon,
    formatKoreanWon
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = UnemploymentCalculator;
}
