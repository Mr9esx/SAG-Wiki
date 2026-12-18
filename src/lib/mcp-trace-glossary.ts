export const terms = {
 BM25: {title:'BM25 · 全文检索相关度',intro:'一种给检索结果排序的方法。它综合关键词出现次数、词的稀有程度，以及原文段落的长度，找出更可能与问题相关的内容。',example:'在 SAG Wiki 中，FTS5 返回的原生 BM25 分数越小，匹配程度越高。展开初始全文检索可查看每个词实际贡献了多少分，以及各候选的排名。',source:'https://sqlite.org/fts5.html#the_bm25_function'},
 FTS5:{title:'FTS5 · 全文搜索索引',intro:'SQLite 内置的全文搜索模块。建立词项索引后，就能快速找到包含指定关键词的原文段落。',example:'SAG Wiki 先执行 MATCH 查询，再使用 BM25 对匹配结果排序。',source:'https://sqlite.org/fts5.html'},
 MATCH:{title:'MATCH · 全文匹配条件',intro:'全文索引用于筛选原文的查询表达式。OR 表示至少包含一项，AND 表示同时满足两项。',example:'本次追踪中的 MATCH 表达式来自服务端记录的实际查询参数，可以查看它要求原文包含哪些关键词。',source:'https://sqlite.org/fts5.html#full_text_query_syntax'},
 TF:{title:'TF · 词频（Term Frequency）',intro:'一个关键词在某段原文中出现的次数。多次出现通常会提高相关度，但增加的收益会逐渐减小。',example:'标题、层级和正文分别记录真实命中次数；加权 TF 将这些位置的命中按权重合并。'},
 DF:{title:'DF · 文档频次（Document Frequency）',intro:'在本次检索范围内，有多少段原文至少出现过一次这个关键词。',example:'如果某个词出现在很多段原文中，它对区分相关结果的作用通常比较小。'},
 IDF:{title:'IDF · 逆文档频率（Inverse Document Frequency）',intro:'衡量关键词在检索范围内的稀有程度。较少出现的词通常获得较高权重。',example:'SAG Wiki 根据真实 DF 和范围大小计算该值；当权重小于或等于零时，当前实现使用 0.000001。'},
 H0:{title:'H0 · 首轮证据判断',intro:'H 表示检索轮次。H0 在初始关键词召回后执行，决策模型逐条判断候选是否提供回答问题所必需的事实。',example:'模型返回的评分用于选取证据和下一轮扩展种子。'},
 H1:{title:'H1 · 下一轮证据判断',intro:'在 H0 找到的原文中选出扩展词，再检索新的候选，组合已有证据进行下一轮判断。H2 等表示后续轮次。',example:'追踪页可以看到实际进入该轮的候选、已有证据及模型返回的评分。'},
 EXPANSION:{title:'扩展词 · 下一轮检索的新关键词',intro:'初次检索找到有用原文后，系统从这些原文中挑出新的搜索词。数字也可能是有意义的词项。',example:'扩展词评分结合实际词频、稀有程度、同句问题词与种子权重。优先级靠前的词会分别用于下一轮必含词查询。'},
 Noul:{title:'Noul · 决策模型评分字段',intro:'SAG Wiki 使用决策模型返回的数值来判断候选原文提供必要证据的程度。',example:'评分越高，候选越有可能成为保留证据或扩展种子。追踪中的数值是模型实际返回的分数。'},
 MCP:{title:'MCP · Model Context Protocol',intro:'让智能体能够调用外部工具和获取资料的协议。',example:'其他智能体通过 MCP 调用 SAG Wiki 的检索和读取工具，当前页面记录这些实际执行过程。'},
} as const;
export type GlossaryTerm=keyof typeof terms;
export function stageGlossary(label:string):GlossaryTerm|undefined{
 if(label.includes('BM25'))return 'BM25';
 if(label.includes('扩展词筛选'))return 'EXPANSION';
 const hop=label.match(/^H(\d+)/);
 if(hop)return hop[1]==='0'?'H0':'H1';
 return undefined;
}
