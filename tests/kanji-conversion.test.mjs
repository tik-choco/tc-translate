import assert from 'node:assert/strict'
import test from 'node:test'
import { translateKanji } from '../src/features/kanji/kanjiConversion.ts'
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
