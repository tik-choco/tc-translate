type XiForms = { 'zh-TW': string; ja: string }

type XiRule = {
  /** Matched against the text ending just before 系. */
  before?: RegExp
  /** Matched against the text starting just after 系. */
  after?: RegExp
  forms: XiForms
}

const SYSTEM: XiForms = { 'zh-TW': '系', ja: '系' }
const RELATION: XiForms = { 'zh-TW': '係', ja: '係' }
const TIE: XiForms = { 'zh-TW': '繫', ja: '繋' }
// Japanese writes 係留, 係泊 where Taiwan writes 繫留, 繫泊.
const MOOR: XiForms = { 'zh-TW': '繫', ja: '係' }

const CONTEXT_LENGTH = 8

// First match wins; anything unmatched stays 系, which is right for 系統, 系列,
// 體系, 科系 and for Traditional or Japanese input, where 系 is already distinct.
// Rules spell out Simplified characters (关, 联, 维) for that same reason.
const rules: XiRule[] = [
  // 相关系统, 互联系统, 三维系统, 核心系统: the word is 系统 / 系列, not 关系 / 联系 / 维系.
  // A following 一, 计… reads as 关系 + 统一, 联系 + 统计 instead.
  { after: /^(?:統|统(?![一计筹领])|列(?![为入出表]))/, forms: SYSTEM },
  { before: /(?:[相有机海开公]关|[关互并串]联|[一二三多运思]维|[骨主]干)$/, after: /^[统列]/, forms: SYSTEM },

  // 关系, 确系, 干系, but not 骨干系…, 若干系….
  { before: /(?:关|确|(?:^|[^骨主若])干)$/, forms: RELATION },
  // 系数, but not 体系数据, 院系数量, 理系数学.
  { before: /(?:^|[^体院水理])$/, after: /^数(?![十百千万据量目字学理])/, forms: RELATION },

  // 系争 (the matter in dispute).
  { after: /^争(?:$|[议物标之专土房合股案])/, forms: RELATION },

  // 联系, 维系, 牵系, 羁系, 魂牵梦系, 紧系.
  { before: /(?:联|(?:^|[^一二三多思纤])维|[连牵萦羁拘囚逮梦]|[^松]紧|^紧)$/, forms: TIE },
  // 心系 and 情系 as verbs open a clause or follow their subject; 核心系, 质心系, 感情系 do not.
  { before: /(?:(?:^|[^\p{Script=Han}])[心情]|[身情一他她我们]心)$/u, forms: TIE },
  // 肠系膜.
  { before: /肠$/, after: /^膜/, forms: TIE },
  // 系鞋带, 系好安全带, 系铃, 系马, 系于一发, 系在腰间.
  {
    after: /^(?:[着上好紧了]|一?条)?(?:鞋带|发带|头巾|裤子|安全带|领带|领结|围巾|围裙|腰带|皮带|裤带|丝带|蝴蝶结|绳|铃|马(?![来达上])|缆|颈|狱|囚|累(?![计积])|缚|囹圄|结(?![构合果束业])|风捕|于一[发线身]|在(?:腰|脖|树|头上|身上|手上|脚上))/,
    forms: TIE,
  },
  // Shorter verbs, unless 系 ends a noun (体系紧密, 中文系留学生).
  {
    before: /(?:^|[^体院文语学科派星理日])$/,
    after: /^(?:带(?![领头来动有给队])|紧(?![张密凑急跟接])|住(?![宅民院房所户居在])|牢|好(?![几多像的\p{Script=Hiragana}])|着(?![重力眼手想实物用\p{Script=Hiragana}])|了(?!解)|念(?![书完到过願]))/u,
    forms: TIE,
  },
  {
    before: /(?:^|[^体院文语学科派星理日])$/,
    after: /^(?:泊|留(?![学校存给下在言任级年]))/,
    forms: MOOR,
  },
]

/** Picks the form of the 系 at `index` in `text` from the word it belongs to. */
export function resolveXi(type: keyof XiForms, text: string, index: number): string {
  const before = text.slice(Math.max(0, index - CONTEXT_LENGTH), index)
  const after = text.slice(index + 1, index + 1 + CONTEXT_LENGTH)
  const rule = rules.find((r) => (r.before?.test(before) ?? true) && (r.after?.test(after) ?? true))
  return (rule?.forms ?? SYSTEM)[type]
}
