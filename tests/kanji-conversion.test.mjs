import assert from 'node:assert/strict'
import test from 'node:test'
import { translateKanji } from '../src/features/kanji/kanjiConversion.ts'
import { glyphFixes, mergedForms } from '../src/features/kanji/mergedForms.ts'
import { toPinyinRuby, toZhuyinRuby } from '../src/features/kanji/pinyinZhuyin.ts'

function assertForms(rows) {
  for (const [source, cn, tw, ja] of rows) {
    assert.equal(translateKanji('zh-CN', source), cn, `${source} → zh-CN`)
    assert.equal(translateKanji('zh-TW', source), tw, `${source} → zh-TW`)
    assert.equal(translateKanji('ja', source), ja, `${source} → ja`)
  }
}

const readings = (tokens) => tokens.map((token) => token.reading)

test('系統 keeps 系 from any of the three scripts', () => {
  assertForms([
    ['分散系統', '分散系统', '分散系統', '分散系統'],
    ['分散系统', '分散系统', '分散系統', '分散系統'],
    ['系', '系', '系', '系'],
    ['系列', '系列', '系列', '系列'],
    ['体系', '体系', '體系', '体系'],
    ['太陽系', '太阳系', '太陽系', '太陽系'],
    ['日系留学生', '日系留学生', '日系留學生', '日系留学生'],
  ])
})

test('Simplified 系 becomes 係 or 繫 according to the word', () => {
  assertForms([
    ['关系', '关系', '關係', '関係'],
    ['系数', '系数', '係數', '係数'],
    ['联系', '联系', '聯繫', '聯繋'],
    ['维系', '维系', '維繫', '維繋'],
    ['系鞋带', '系鞋带', '繫鞋帶', '繋鞋帯'],
    ['系好安全带', '系好安全带', '繫好安全帶', '繋好安全帯'],
    ['心系于', '心系于', '心繫於', '心繋于'],
    ['系在腰间', '系在腰间', '繫在腰間', '繋在腰間'],
    ['系马', '系马', '繫馬', '繋馬'],
    ['紧系', '紧系', '緊繫', '緊繋'],
    ['系争物', '系争物', '係爭物', '係争物'],
    ['系留', '系留', '繫留', '係留'],
  ])
})

test('系 is resolved per occurrence, not per character or per substring', () => {
  assertForms([
    ['联系系统和关系', '联系系统和关系', '聯繫系統和關係', '聯繋系統和関係'],
    ['相关系统', '相关系统', '相關系統', '相関系統'],
    ['三维系统', '三维系统', '三維系統', '三維系統'],
    ['关系紧张', '关系紧张', '關係緊張', '関係緊張'],
    ['中心系列', '中心系列', '中心系列', '中心系列'],
    // Characters outside the BMP before 系 must not shift the lookup.
    ['😀𠮷联系', '😀𠮷联系', '😀𠮷聯繫', '😀𠮷聯繋'],
  ])
  assert.equal(translateKanji('zh-TW', '关联系统'), '關聯系統')
  assert.equal(translateKanji('zh-TW', '体系数据'), '體系數據')
})

test('係, 繫 and 繋 keep their own forms, and 關係 becomes 関係 in Japanese', () => {
  assertForms([
    ['關係', '关系', '關係', '関係'],
    ['関係', '关系', '關係', '関係'],
    ['聯繫', '联系', '聯繫', '聯繋'],
    ['繋', '系', '繫', '繋'],
    ['係', '系', '係', '係'],
  ])
})

test('unrelated conversions and non-Han text are unchanged', () => {
  assertForms([
    ['漢字', '汉字', '漢字', '漢字'],
    ['学习', '学习', '學習', '学習'],
    ['图书馆', '图书馆', '圖書館', '図書館'],
    ['かな ABC 123\n。', 'かな ABC 123\n。', 'かな ABC 123\n。', 'かな ABC 123\n。'],
    ['', '', '', ''],
  ])
})

test('readings follow the converted 系', () => {
  assert.deepEqual(readings(toPinyinRuby(translateKanji('zh-CN', '分散系統'))), ['fēn', 'sàn', 'xì', 'tǒng'])
  assert.deepEqual(
    readings(toZhuyinRuby(translateKanji('zh-TW', '分散系統'))),
    readings(toZhuyinRuby('分散系統')),
  )
  assert.equal(readings(toZhuyinRuby(translateKanji('zh-TW', '分散系統')))[2], 'ㄒㄧ`')
  // Simplified input reaches the pinyin row untouched.
  assert.deepEqual(toPinyinRuby(translateKanji('zh-CN', '联系')), toPinyinRuby('联系'))
})

function assertFromSimplified(rows) {
  assertForms(rows.map(([source, tw, ja]) => [source, source, tw, ja]))
}

test('Simplified characters that merged several others follow the word', () => {
  assertFromSimplified([
    ['发展', '發展', '発展'],
    ['头发', '頭髮', '頭髪'],
    ['干部', '幹部', '幹部'],
    ['干净', '乾淨', '乾浄'],
    ['干涉', '干涉', '干渉'],
    ['这里', '這裡', '這裏'],
    ['里面', '裡面', '裏面'],
    ['公里', '公里', '公里'],
    ['以后', '以後', '以後'],
    ['皇后', '皇后', '皇后'],
    ['面包', '麵包', '麺包'],
    ['方面', '方面', '方面'],
    ['台风', '颱風', '台風'],
    ['台湾', '台灣', '台湾'],
    ['电台', '電台', '電台'],
    ['核心', '核心', '核心'],
    ['只有', '只有', '只有'],
    ['三只猫', '三隻貓', '三隻猫'],
    ['里面只有一只猫', '裡面只有一隻貓', '裏面只有一隻猫'],
    ['复杂', '複雜', '複雑'],
    ['恢复', '恢復', '恢復'],
    ['答复', '答覆', '答覆'],
    ['钟表', '鐘錶', '鐘表'],
    ['历史', '歷史', '歴史'],
    ['日历', '日曆', '日暦'],
    ['机器', '機器', '機器'],
    ['斗争', '鬥爭', '闘争'],
    ['北斗', '北斗', '北斗'],
  ])
})

test('the longest word wins over one that straddles a boundary', () => {
  assertFromSimplified([
    ['市长发表', '市長發表', '市長発表'],
    ['开发式', '開發式', '開発式'],
    ['不能干涉', '不能干涉', '不能干渉'],
    ['饼干不好', '餅乾不好', '餅乾不好'],
    ['三天后', '三天後', '三天後'],
    ['见面条件', '見面條件', '見面条件'],
    ['舞台风格', '舞台風格', '舞台風格'],
    ['中国制度', '中國制度', '中国制度'],
    ['四周年', '四週年', '四週年'],
    ['很困难', '很困難', '很困難'],
    ['头发和发展', '頭髮和發展', '頭髪和発展'],
  ])
})

test('Traditional and Japanese input keeps characters that are already right', () => {
  assertForms([
    ['國會後面的里長', '国会后面的里长', '國會後面的里長', '国会後面的里長'],
    ['幹部機械', '干部机械', '幹部機械', '幹部機械'],
    ['日本語の机', '日本语の机', '日本語の机', '日本語の机'],
    ['髪型と発展', '发型と发展', '髮型と發展', '髪型と発展'],
    ['裏と表', '里と表', '裏と表', '裏と表'],
    // Characters Japanese merged as well still follow the word.
    ['余りと台風', '余りと台风', '餘りと颱風', '余りと台風'],
  ])
  // Each line is judged by its own script.
  assert.equal(translateKanji('zh-TW', '日本語の机\n计算机\n联系'), '日本語の机\n計算機\n聯繫')
})

test('duplicate rows normalize standard and variant inputs to the same regional forms', () => {
  for (const [cn, tw, ja, variant] of [
    ['册', '冊', '冊'],
    ['戏', '戲', '戯', '戱'],
    ['叙', '敘', '叙', '敍'],
    ['绪', '緒', '緒', '緖'],
    ['卫', '衛', '衛', '衞'],
    ['镇', '鎮', '鎮', '鎭'],
    ['颠', '顛', '顛', '顚'],
    ['饮', '飲', '飲', '飮'],
    ['饼', '餅', '餅', '餠'],
  ]) {
    for (const source of new Set([cn, tw, ja, variant].filter(Boolean))) {
      assertForms([[source, cn, tw, ja]])
    }
  }
})

test('characters listed in several rows use their usual form', () => {
  assert.equal(translateKanji('zh-TW', '说为强众监扬册绿录'), '說為強眾監揚冊綠錄')
  assert.equal(translateKanji('ja', '说为强众监扬册绿录'), '説為強衆監揚冊緑録')
})

test('one-to-one variants use the common standard form in all three regions', () => {
  // Variant → standard in 通用规范汉字表 and Taiwan's 常用國字標準字體表.
  // The Japanese column already contains the shared form.
  const pairs = '卽即 吿告 姸妍 尙尚 屛屏 愼慎 敎教 槪概 淸清 甁瓶 眞真 逬迸 郞郎 靑青 飜翻'
  for (const [variant, standard] of pairs.split(' ')) {
    assertForms([
      [variant, standard, standard, standard],
      [standard, standard, standard, standard],
    ])
  }
  // 真 must also match the word that selects 蹟 over 跡.
  assertForms([['眞迹', '真迹', '真蹟', '真蹟']])
})

test('Japanese uses the Jōyō form shared with Taiwan on these one-to-one rows', () => {
  // Japanese previously used the Simplified form. 淵 is a jinmeiyō kanji.
  const pairs = '夢梦 恥耻 掛挂 棄弃 決决 況况 涼凉 淵渊 猶犹 砲炮 糧粮 網网 脈脉 蓋盖 詠咏 韻韵'
  for (const [standard, simplified] of pairs.split(' ')) {
    assertForms([
      [simplified, simplified, standard, standard],
      [standard, simplified, standard, standard],
    ])
  }
  // These Japanese variants remain valid inputs alongside both Chinese forms.
  for (const [variant, standard, simplified] of ['篭籠笼', '貭質质']) {
    for (const source of [variant, standard, simplified]) {
      assertForms([[source, simplified, standard, standard]])
    }
  }
  assertForms([
    ['干粮', '干粮', '乾糧', '乾糧'],
    ['网游', '网游', '網遊', '網遊'],
  ])
})

test('研 stays the standard form, and its variant 硏 is read as 研', () => {
  assertForms([
    ['學習與研究', '学习与研究', '學習與研究', '学習与研究'],
    ['学习与研究', '学习与研究', '學習與研究', '学習与研究'],
    ['研究', '研究', '研究', '研究'],
    ['硏究', '研究', '研究', '研究'],
    // Words containing 研 still decide the form of the character next to it.
    ['研制', '研制', '研製', '研製'],
    ['研发', '研发', '研發', '研発'],
    ['研究系统和关系', '研究系统和关系', '研究系統和關係', '研究系統和関係'],
  ])
  assert.deepEqual(readings(toPinyinRuby(translateKanji('zh-CN', '學習與研究'))), ['xué', 'xí', 'yǔ', 'yán', 'jiū'])
  assert.deepEqual(
    readings(toZhuyinRuby(translateKanji('zh-TW', '學習與研究'))),
    readings(toZhuyinRuby('學習與研究')),
  )
})

test('the word table is well formed', () => {
  for (const [char, forms] of Object.entries(mergedForms)) {
    const seen = new Set()
    for (const word of Object.values(forms).flatMap((words) => words.split(/\s+/).filter(Boolean))) {
      assert.ok(word.includes(char), `${word} does not contain ${char}`)
      assert.ok(!seen.has(word), `${word} is listed twice for ${char}`)
      seen.add(word)
    }
  }
  for (const pairs of Object.values(glyphFixes)) {
    for (const pair of pairs.trim().split(/\s+/)) assert.equal(Array.from(pair).length, 2, pair)
  }
})
