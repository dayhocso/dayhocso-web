# Khóa Ôn tập môn Tiếng Anh: 60 bài Video SCORM từ danh sách phát "Ôn thi THPT - môn Tiếng Anh" (kênh @dayhocso8389),
# 30 bài × 2 phần (P1 Từ vựng và Ngữ pháp, P2 Chiến thuật và Luyện đề), câu hỏi soạn theo bộ slide của từng bài.
# Mốc câu hỏi: P1 ở 45% (nội dung đầu bài) và gần cuối video; P2 ở 25% (chiến thuật) và gần cuối video.
# Bài 1 dùng mốc dò chính xác theo khung hình (dừng ngay trước khi video hiện đáp án).
# Chạy: python3 tools/tao-khoa-anh-on-tap.py → data/khoa-hoc/anh-on-tap.json
import json, random
from pathlib import Path

# (bài, tên bài, chuyên đề, [(mã YouTube P1, "m:ss"), (mã YouTube P2, "m:ss")])
VIDEOS = [
    (1, "Unit 1: Life stories we admire", "anh-unit", [("1CgLuUdOPvc", "14:32"), ("iR7vOneTqHk", "12:41")]),
    (2, "Unit 2: A multicultural world", "anh-unit", [("IHfftt9-r-A", "11:38"), ("Ur8o7_Shlw0", "10:53")]),
    (3, "Unit 3: Green living", "anh-unit", [("dsS3KcT9c7E", "11:39"), ("7YRB8bSkzUw", "10:04")]),
    (4, "Unit 4: Urbanisation", "anh-unit", [("JtiyH_vMm24", "12:03"), ("shqjrTJ7_Bo", "10:44")]),
    (5, "Unit 5: The world of work", "anh-unit", [("dYGqG-TvNZE", "11:29"), ("DkVqIdVCdxQ", "10:27")]),
    (6, "Unit 6: Artificial intelligence", "anh-unit", [("3ERq_CMr1Rg", "11:25"), ("j_nRCqvHagw", "10:07")]),
    (7, "Unit 7: The world of mass media", "anh-unit", [("S7Q8_O1LjLk", "11:45"), ("Jnt475Jqz5U", "10:38")]),
    (8, "Unit 8: Wildlife conservation", "anh-unit", [("YW5PcNreClY", "11:49"), ("b_7UYaockr0", "10:43")]),
    (9, "Unit 9: Career paths", "anh-unit", [("IrdtFuB7TFM", "10:05"), ("rCFm1qSvIys", "10:36")]),
    (10, "Unit 10: Lifelong learning", "anh-unit", [("zYanxsJlyh8", "12:51"), ("1GFAylksJ5Q", "10:38")]),
    (11, "Hệ thống các thì động từ và sự phối thì", "ngu-phap", [("w562RkU0jNI", "11:31"), ("B6o12H37UOc", "12:01")]),
    (12, "Câu bị động và các dạng bị động đặc biệt", "ngu-phap", [("8l59e9oUXF4", "11:36"), ("LB34lU9Otis", "11:23")]),
    (13, "Mệnh đề quan hệ và rút gọn mệnh đề quan hệ", "ngu-phap", [("sAeO7f0MsTA", "9:46"), ("cygcbsLFNDU", "11:15")]),
    (14, "Danh động từ (Gerund) và động từ nguyên mẫu (Infinitive)", "ngu-phap", [("Nweh1FBrsdc", "13:07"), ("5z8CX0TW8CM", "11:39")]),
    (15, "Mệnh đề danh từ và mệnh đề trạng ngữ liên kết câu", "ngu-phap", [("wTAvwrvtgzQ", "10:03"), ("MWCeKm0L9SM", "11:04")]),
    (16, "Cấu trúc so sánh và từ loại (Word form)", "ngu-phap", [("Jrp0NqEKDp8", "10:25"), ("BN99bhBT0Jw", "11:15")]),
    (17, "Giới từ, mạo từ và lượng từ (Quantifiers)", "ngu-phap", [("qDW1x7Lb624", "10:38"), ("6iPpONhRi0Q", "11:11")]),
    (18, "Động từ khuyết thiếu và câu điều kiện nâng cao", "ngu-phap", [("-q5w0XRs95s", "10:03"), ("L0FL6nan5bY", "11:18")]),
    (19, "Cụm động từ (Phrasal verbs) thông dụng THPT", "tu-vung", [("MCSpsgOxqkE", "12:06"), ("i04IGtsnFRc", "10:55")]),
    (20, "Kết hợp từ (Collocations) và từ cùng trường nghĩa", "tu-vung", [("_7-Ky-KvzAw", "12:52"), ("fOz5Z72iq8o", "11:15")]),
    (21, "Thành ngữ (Idioms) và ngôn ngữ giao tiếp thực tế", "tu-vung", [("C7ughSIEERQ", "11:50"), ("HsGRLl7suf4", "11:38")]),
    (22, "Ôn tập từ vựng mở rộng theo chủ điểm Xã hội và Công nghệ", "tu-vung", [("06NbVGLKs8s", "12:35"), ("tH8g1RHIiK0", "11:14")]),
    (23, "Chiến thuật đọc điền thông báo và tờ rơi (12 câu)", "sap-xep-van-ban", [("0P5eYGjVMWY", "9:38"), ("1Q0NxZOPvxg", "10:05")]),
    (24, "Chiến thuật sắp xếp hội thoại, thư và đoạn văn (5 câu)", "sap-xep-van-ban", [("KW4z3DyYHu8", "10:57"), ("m_uIaJr6y1I", "10:46")]),
    (25, "Chiến thuật đọc điền khuyết đoạn văn 5 câu (ngữ pháp và ngữ nghĩa)", "sap-xep-van-ban", [("lcGiJRwGIvs", "10:21"), ("AW2qAEazoME", "10:58")]),
    (26, "Thực hành tổng hợp đọc điền và sắp xếp nâng cao", "sap-xep-van-ban", [("Xr0JxN3TBqY", "9:30"), ("o6L2-BgpevI", "10:05")]),
    (27, "Kỹ năng đọc hiểu 8 câu: tìm chi tiết, từ vựng và paraphrase", "doc-hieu", [("a0TfWt95wP0", "9:55"), ("V-_I2Oys92g", "10:11")]),
    (28, "Kỹ năng đọc hiểu 10 câu: suy luận, chèn câu và tóm tắt đoạn", "doc-hieu", [("D75vBdbOhtM", "9:32"), ("sBjT8EH-fjk", "10:57")]),
    (29, "Giải đề thi thử chuẩn cấu trúc Bộ GD&ĐT (Đề số 1 và 2)", "anh-luyen-de", [("t6QEWtXNbDU", "10:28"), ("BUGpdB6QHpQ", "9:51")]),
    (30, "Tổng ôn và giải đề thi thử nâng cao (Đề số 3 và 4)", "anh-luyen-de", [("9fq_x9vqa3U", "7:10"), ("0XHy9DvShrY", "14:10")]),
]

# Chuyên đề thêm trên web (ngoài 4 chuyên đề có sẵn trong catalog: ngu-phap, tu-vung, sap-xep-van-ban, doc-hieu).
# order -1: đứng trước các chuyên đề có sẵn (số thứ tự 0–3), để các bài xếp liền từ Bài 1 đến Bài 30.
NEW_TOPICS = {
    "anh-unit": ("Từ vựng và ngữ pháp theo Unit (Tiếng Anh 12 Global Success)", -1),
    "anh-luyen-de": ("Luyện đề tổng hợp", 101),
}

# Câu hỏi: (bài, phần) → [(mốc, câu hỏi, đáp án đúng, [3 phương án sai], lời giải)]
# mốc: số < 1 là tỉ lệ thời lượng; "end" là 8 giây trước khi hết video; số ≥ 1 là giây.
Q = {
    # ---------- Bài 1: mốc dò chính xác theo khung hình ----------
    (1, 1): [
        (552, "Choose the word closest in meaning to “overcome”.", "get over", ["give up", "pass away", "set up"], "overcome = get over: vượt qua (Helen Keller overcame many hardships)."),
        (552, "Many people feel great ___ for Marie Curie's work.", "admiration", ["admire", "admirable", "admiring"], "Sau tính từ great cần danh từ: admiration."),
        (552, "Beethoven ___ his life to music.", "devoted", ["contributed", "achieved", "inspired"], "devote one's life to: cống hiến cả đời cho."),
        (869.5, "Stephen Hawking ___ at Cambridge when doctors found he had a serious illness.", "was studying", ["studied", "is studying", "has studied"], "Hành động đang diễn ra (quá khứ tiếp diễn) thì bị hành động khác xen vào (when + V2)."),
        (869.5, "Which sentence is correct?", "While I was watching TV, the phone rang.", ["While I watched TV, the phone was ringing.", "When I was arriving, she cooked.", "She didn't went to school yesterday."], "Hành động dài dùng quá khứ tiếp diễn, hành động ngắn xen vào dùng quá khứ đơn."),
    ],
    (1, 2): [
        (299.6, "LIFE STORIES EXHIBITION – Discover the lives of people who (1) ___ the world!", "changed", ["changing", "were changing", "change"], "Những người ấy đã làm thay đổi thế giới: hành động đã kết thúc, dùng quá khứ đơn."),
        (368.3, "Learn about their (2) ___ and great achievements.", "hardships", ["hardship", "hard", "hardly"], "Sau their cần danh từ; and great achievements là số nhiều nên chọn hardships."),
        (368.3, "Students who (3) ___ it last year gave it 5 stars.", "visited", ["visit", "were visiting", "have visited"], "Dấu hiệu last year: quá khứ đơn."),
        (469.0, "Order the sentences: a. Later, she moved to Paris to study physics. b. Marie Curie was born in Warsaw in 1867. c. In 1903, she won the Nobel Prize in Physics. d. While she was studying there, she met Pierre. e. Eventually, she won two Nobel Prizes.", "b-a-d-c-e", ["b-d-a-c-e", "a-b-d-e-c", "b-a-c-d-e"], "Mở bằng năm sinh (b); there trong d chỉ Paris nên d sau a; Eventually đứng cuối."),
        (534.3, "Helen Keller ___ her sight and hearing when she was a baby.", "lost", ["was losing", "loses", "has lost"], "Sự việc đã xảy ra và kết thúc trong quá khứ: quá khứ đơn."),
        (534.3, "While Edison ___ on the light bulb, he tested thousands of materials.", "was working", ["worked", "works", "had work"], "Sau While dùng quá khứ tiếp diễn cho hành động kéo dài."),
        (643.5, "Beethoven's most “admired” works were written when he was almost deaf. The word “admired” is closest in meaning to ___.", "respected", ["ignored", "criticised", "forgotten"], "admired = respected: được ngưỡng mộ, kính trọng."),
        (643.5, "“Although he was almost deaf in his final years, he continued composing.” Which is TRUE about Beethoven?", "He composed despite hearing loss.", ["He was born deaf.", "He stopped composing.", "He lost his hearing as a child."], "Although … he continued composing: ông vẫn sáng tác dù gần như bị điếc."),
    ],
    # ---------- Bài 2 ----------
    (2, 1): [
        (0.45, "Choose the word closest in meaning to “heritage”.", "things passed down from the past", ["a modern invention", "a type of food", "a foreign language"], "heritage: di sản, những gì được truyền lại từ quá khứ."),
        ("end", "___ Mekong flows through six countries, and ___ Vietnam is one of them.", "The / Ø", ["Ø / the", "A / the", "The / the"], "Tên sông dùng the; tên quốc gia (Vietnam) không dùng mạo từ."),
    ],
    (2, 2): [
        (0.25, "In a gap-fill, the blank is before “hour” in “It took ___ hour to cook the dish.” Which article is correct?", "an", ["a", "the", "no article"], "Chọn a/an theo âm đầu: hour bắt đầu bằng âm nguyên âm /aʊ/ nên dùng an."),
        ("end", "She is ___ honest person who works as ___ interpreter.", "an / an", ["a / an", "an / a", "the / an"], "honest (h câm) và interpreter đều bắt đầu bằng âm nguyên âm."),
    ],
    # ---------- Bài 3 ----------
    (3, 1): [
        (0.45, "Cycling to school helps reduce your carbon ___.", "footprint", ["print", "step", "mark"], "Collocation: carbon footprint – dấu chân các-bon."),
        ("end", "He recycles all his plastic bottles, ___ helps the environment.", "which", ["that", "who", "what"], "Sau dấu phẩy, which thay cho cả mệnh đề phía trước; không dùng that."),
    ],
    (3, 2): [
        (0.25, "Our success depends ___ every student.", "on", ["of", "in", "from"], "depend on: phụ thuộc vào."),
        ("end", "Air pollution can result ___ serious health problems.", "in", ["from", "of", "on"], "result in = gây ra (dẫn đến kết quả); result from = bắt nguồn từ."),
    ],
    # ---------- Bài 4 ----------
    (4, 1): [
        (0.45, "Many young people ___ from rural areas to cities to find jobs.", "migrate", ["immigrate", "emigrate abroad", "commute"], "migrate: di cư (từ nông thôn ra thành thị)."),
        ("end", "We ___ in this city since 2010.", "have lived", ["lived", "are living", "live"], "since + mốc thời gian: thì hiện tại hoàn thành."),
    ],
    (4, 2): [
        (0.25, "Which time expression goes with the past simple, NOT the present perfect?", "two years ago", ["since 2015", "for five years", "so far"], "ago, last, in + năm: quá khứ đơn; since, for, so far: hiện tại hoàn thành."),
        ("end", "The more people move to the city, ___ houses become.", "the more expensive", ["more expensive", "the most expensive", "the expensive"], "So sánh kép: The + so sánh hơn …, the + so sánh hơn …"),
    ],
    # ---------- Bài 5 ----------
    (5, 1): [
        (0.45, "A person who is applying for a job is called a ___.", "candidate", ["employer", "manager", "colleague"], "candidate: ứng viên."),
        ("end", "She was tired, ___ she finished the report on time.", "but", ["so", "because", "or"], "but nối hai ý tương phản trong câu ghép (FANBOYS)."),
    ],
    (5, 2): [
        (0.25, "___ he had little experience, he got the job.", "Although", ["Because", "So", "Despite"], "Although + mệnh đề chỉ sự nhượng bộ; despite đi với danh từ / V-ing."),
        ("end", "Employers value soft ___ such as teamwork and communication.", "skills", ["works", "jobs", "abilities to"], "soft skills: kỹ năng mềm."),
    ],
    # ---------- Bài 6 ----------
    (6, 1): [
        (0.45, "Some people worry that robots will ___ human workers.", "replace", ["repair", "remind", "respect"], "replace: thay thế."),
        ("end", "I had the technician ___ my laptop yesterday.", "repair", ["to repair", "repaired", "repairing"], "Sai khiến chủ động: have sb + V nguyên mẫu."),
    ],
    (6, 2): [
        (0.25, "She got her brother ___ the new app for her.", "to install", ["install", "installed", "installing"], "get sb + to V (sai khiến chủ động với get)."),
        ("end", "We are going to have our house ___ next week.", "painted", ["paint", "to paint", "painting"], "Sai khiến bị động: have sth + V3."),
    ],
    # ---------- Bài 7 ----------
    (7, 1): [
        (0.45, "Always check a ___ source before sharing news online.", "reliable", ["viral", "fake", "careless"], "reliable source: nguồn tin đáng tin cậy."),
        ("end", "The video was ___ funny that it went viral overnight.", "so", ["such", "too", "very"], "so + tính từ + that: quá … đến nỗi."),
    ],
    (7, 2): [
        (0.25, "It was ___ an interesting podcast that I listened to it twice.", "such", ["so", "too", "very"], "such + (a/an) + tính từ + danh từ + that."),
        ("end", "He talks ___ he knew everything about the news.", "as if", ["so that", "such as", "unless"], "as if / as though: như thể (chỉ cách thức)."),
    ],
    # ---------- Bài 8 ----------
    (8, 1): [
        (0.45, "The Saola is an ___ species living in Vietnam's forests.", "endangered", ["endanger", "danger", "dangerously"], "endangered species: loài có nguy cơ tuyệt chủng (tính từ đứng trước danh từ)."),
        ("end", "___ we protect their habitats, many animals will become extinct.", "Unless", ["If", "As long as", "Provided that"], "Unless = if … not: nếu không bảo vệ môi trường sống thì nhiều loài sẽ tuyệt chủng."),
    ],
    (8, 2): [
        (0.25, "You can visit the national park ___ you follow the rules.", "as long as", ["unless", "although", "so that"], "as long as / provided that: miễn là (điều kiện)."),
        ("end", "Tigers are not ___ common in the wild as they used to be.", "as", ["so much", "than", "more"], "So sánh bằng: (not) as + tính từ + as."),
    ],
    # ---------- Bài 9 ----------
    (9, 1): [
        (0.45, "He chose an ___ instead of a university degree to learn a trade.", "apprenticeship", ["application", "appointment", "achievement"], "apprenticeship: học việc, học nghề."),
        ("end", "I'm looking forward to ___ from the company.", "hearing", ["hear", "heard", "be heard"], "look forward to + V-ing (to là giới từ)."),
    ],
    (9, 2): [
        (0.25, "Our class needs to ___ a better plan for Career Day.", "come up with", ["come down with", "put up with", "get on with"], "come up with: nghĩ ra (ý tưởng, kế hoạch)."),
        ("end", "Workers should not have to ___ unfair treatment at work.", "put up with", ["look forward to", "come up with", "drop out of"], "put up with: chịu đựng."),
    ],
    # ---------- Bài 10 ----------
    (10, 1): [
        (0.45, "___ is the key to successful self-study.", "Self-discipline", ["Self-disciplined", "Self-disciplining", "Discipline self"], "Chủ ngữ cần danh từ: self-discipline (tính kỷ luật tự giác)."),
        ("end", "My teacher advised me ___ an online course.", "to take", ["take", "taking", "took"], "advise sb to do sth."),
    ],
    (10, 2): [
        (0.25, "Mai suggested ___ a study group.", "forming", ["to form", "form", "formed"], "suggest + V-ing (hoặc suggest that + S + V)."),
        ("end", "“Don't give up,” the coach said to us. → The coach told us ___ give up.", "not to", ["to not", "don't", "not"], "Tường thuật mệnh lệnh phủ định: tell sb not to do sth."),
    ],
    # ---------- Bài 11 ----------
    (11, 1): [
        (0.45, "Which time expression is a sign of the present perfect?", "so far", ["yesterday", "last week", "at the moment"], "so far, since, for, already, yet: hiện tại hoàn thành."),
        ("end", "By the time we arrived, the film ___.", "had started", ["started", "has started", "was starting"], "By the time + quá khứ đơn, mệnh đề chính dùng quá khứ hoàn thành."),
    ],
    (11, 2): [
        (0.25, "I will call you as soon as I ___ home.", "get", ["will get", "got", "am getting"], "Sau as soon as, when, until … chỉ tương lai dùng hiện tại đơn."),
        ("end", "When I came in, my mother ___ dinner, so the kitchen smelled wonderful.", "was cooking", ["cooked", "has cooked", "cooks"], "Hành động đang diễn ra thì hành động khác xen vào."),
    ],
    # ---------- Bài 12 ----------
    (12, 1): [
        (0.45, "The new bridge ___ next year.", "will be built", ["will build", "is building", "has built"], "Bị động tương lai đơn: will be + V3."),
        ("end", "The homework must ___ before Friday.", "be finished", ["finish", "be finishing", "finished"], "Bị động với động từ khuyết thiếu: modal + be + V3."),
    ],
    (12, 2): [
        (0.25, "It ___ that the museum is the oldest in the city.", "is said", ["says", "is saying", "said"], "Bị động với động từ tường thuật: It is said that …"),
        ("end", "People believe that he is very rich. → He ___ very rich.", "is believed to be", ["is believed being", "believes to be", "is believing to be"], "S + be + believed + to V (cùng thì với mệnh đề sau)."),
    ],
    # ---------- Bài 13 ----------
    (13, 1): [
        (0.45, "The woman ___ car was stolen called the police.", "whose", ["who", "whom", "which"], "whose + danh từ: chỉ sở hữu."),
        ("end", "Hanoi, ___ I was born, is the capital of Vietnam.", "where", ["which", "that", "when"], "where thay cho trạng ngữ nơi chốn; mệnh đề không xác định có dấu phẩy."),
    ],
    (13, 2): [
        (0.25, "The boy ___ next to me is my cousin.", "sitting", ["sat", "to sit", "is sitting"], "Rút gọn mệnh đề quan hệ chủ động bằng V-ing (who is sitting → sitting)."),
        ("end", "Neil Armstrong was the first man ___ on the moon.", "to walk", ["walking", "walked", "walks"], "Sau the first / the last / the only dùng to V để rút gọn."),
    ],
    # ---------- Bài 14 ----------
    (14, 1): [
        (0.45, "She avoids ___ junk food.", "eating", ["to eat", "eat", "eaten"], "avoid + V-ing."),
        ("end", "They decided ___ a new house.", "to buy", ["buying", "buy", "bought"], "decide + to V."),
    ],
    (14, 2): [
        (0.25, "I'll never forget ___ the Eiffel Tower for the first time. (It happened last year.)", "seeing", ["to see", "see", "to seeing"], "forget + V-ing: quên việc đã làm; forget + to V: quên phải làm."),
        ("end", "He stopped ___ a coffee because he was tired.", "to buy", ["buying", "buy", "bought"], "stop + to V: dừng lại để làm việc khác; stop + V-ing: thôi làm việc gì."),
    ],
    # ---------- Bài 15 ----------
    (15, 1): [
        (0.45, "I don't know ___ she will come to the party or not.", "whether", ["that", "what", "which"], "whether … or not: liệu … hay không (mệnh đề danh từ)."),
        ("end", "___ the heavy rain, the match continued.", "Despite", ["Although", "Because", "Since"], "Despite + danh từ / V-ing; Although + mệnh đề."),
    ],
    (15, 2): [
        (0.25, "He studied hard ___ he could pass the exam.", "so that", ["because", "although", "unless"], "so that + mệnh đề: để mà (chỉ mục đích)."),
        ("end", "Because it was late, we took a taxi. → ___, we took a taxi.", "Because of the late hour", ["Because the late hour", "Despite the late hour", "Although the late hour"], "Because of + cụm danh từ thay cho because + mệnh đề."),
    ],
    # ---------- Bài 16 ----------
    (16, 1): [
        (0.45, "Her ___ of the project was impressive.", "management", ["manage", "manageable", "managerial"], "Sau tính từ sở hữu (her) cần danh từ; hậu tố -ment tạo danh từ."),
        ("end", "This is ___ book I have ever read.", "the most interesting", ["more interesting", "most interesting", "the more interesting"], "So sánh nhất với tính từ dài: the most + adj; dấu hiệu have ever read."),
    ],
    (16, 2): [
        (0.25, "He drives very ___.", "carefully", ["careful", "care", "carefulness"], "Sau động từ thường cần trạng từ."),
        ("end", "This phone is ___ more expensive than that one.", "much", ["very", "most", "so"], "Nhấn mạnh so sánh hơn: much / far / a lot + so sánh hơn."),
    ],
    # ---------- Bài 17 ----------
    (17, 1): [
        (0.45, "The meeting starts ___ 9 a.m. ___ Monday.", "at / on", ["in / on", "on / at", "at / in"], "at + giờ; on + thứ, ngày."),
        ("end", "There isn't ___ milk left in the fridge.", "much", ["many", "few", "a few"], "milk không đếm được: much / little."),
    ],
    (17, 2): [
        (0.25, "Only ___ students passed the test, so the teacher was disappointed.", "a few", ["a little", "much", "little"], "students đếm được số nhiều: a few / few (ở đây nghĩa “một vài”)."),
        ("end", "She is good ___ maths but afraid ___ public speaking.", "at / of", ["in / of", "at / with", "on / of"], "good at, afraid of."),
    ],
    # ---------- Bài 18 ----------
    (18, 1): [
        (0.45, "The lights are off. They ___ be at home.", "can't", ["must", "should", "need"], "can't: suy đoán chắc chắn là không (hiện tại)."),
        ("end", "The road is wet. It ___ last night.", "must have rained", ["must rain", "can't have rained", "should rain"], "must have + V3: suy đoán chắc chắn về quá khứ."),
    ],
    (18, 2): [
        (0.25, "If I ___ you, I would accept the offer.", "were", ["am", "had been", "will be"], "Câu điều kiện loại 2: If + quá khứ đơn (be → were)."),
        ("end", "___ I known about the problem, I would have helped you.", "Had", ["If", "Have", "Were"], "Đảo ngữ điều kiện loại 3: Had + S + V3, …"),
    ],
    # ---------- Bài 19 ----------
    (19, 1): [
        (0.45, "Please ___ your shoes before entering the room.", "take off", ["take up", "put on", "get off"], "take off: cởi (giày, áo)."),
        ("end", "The meeting was ___ because the manager was sick.", "called off", ["called on", "put up", "taken off"], "call off = cancel: hủy bỏ."),
    ],
    (19, 2): [
        (0.25, "I need to ___ this word in the dictionary.", "look up", ["look after", "look for", "look into"], "look up: tra cứu (từ điển)."),
        ("end", "Which sentence is correct?", "I'll look after it.", ["I'll look it after.", "I'll pick up it.", "I'll turn off it."], "look after không tách được; pick up, turn off tách được nên phải nói pick it up, turn it off."),
    ],
    # ---------- Bài 20 ----------
    (20, 1): [
        (0.45, "Students should ___ an effort to improve their English.", "make", ["do", "take", "have"], "make an effort: cố gắng."),
        ("end", "The researchers ___ a survey of 500 teenagers.", "conducted", ["made", "did", "played"], "conduct a survey: tiến hành khảo sát."),
    ],
    (20, 2): [
        (0.25, "Could you ___ me a favour?", "do", ["make", "take", "give"], "do sb a favour: giúp ai một việc."),
        ("end", "Teachers play an important ___ in students' lives.", "role", ["part of", "job", "work"], "play an important role in: đóng vai trò quan trọng."),
    ],
    # ---------- Bài 21 ----------
    (21, 1): [
        (0.45, "The test was a piece of ___; everyone finished it in ten minutes.", "cake", ["bread", "pie", "candy"], "a piece of cake: rất dễ."),
        ("end", "“Would you like some more tea?” – “___”", "Yes, please.", ["Yes, I would like.", "No, I don't.", "You're welcome."], "Đáp lời mời lịch sự: Yes, please / No, thanks."),
    ],
    (21, 2): [
        (0.25, "“Thank you for helping me.” – “___”", "It's my pleasure.", ["Yes, I do.", "Never mind.", "Of course not."], "Đáp lời cảm ơn: It's my pleasure / You're welcome."),
        ("end", "I felt under the ___, so I stayed at home.", "weather", ["rain", "sun", "cloud"], "under the weather: hơi mệt, không khỏe."),
    ],
    # ---------- Bài 22 ----------
    (22, 1): [
        (0.45, "The word “essential” is closest in meaning to ___.", "necessary", ["optional", "harmful", "expensive"], "essential = necessary: cần thiết."),
        ("end", "The instructions were so ___ that nobody understood them.", "unclear", ["disclear", "inclear", "misclear"], "Tiền tố un- tạo nghĩa phủ định: unclear."),
    ],
    (22, 2): [
        (0.25, "The word “decline” is OPPOSITE in meaning to ___.", "increase", ["decrease", "fall", "drop"], "decline (giảm) trái nghĩa với increase (tăng)."),
        ("end", "Spending too much time online can make teenagers ___.", "isolated", ["isolate", "isolation", "isolating"], "make sb + tính từ; isolated: bị cô lập."),
    ],
    # ---------- Bài 23 ----------
    (23, 1): [
        (0.45, "Choose the correct order of adjectives: “a ___ bag”.", "beautiful small brown leather", ["small beautiful leather brown", "brown beautiful small leather", "leather small brown beautiful"], "OSASCOMP: Opinion – Size – Age – Shape – Colour – Origin – Material – Purpose."),
        ("end", "Don't miss this ___ opportunity to learn English with native speakers!", "fantastic", ["fantasy", "fantastically", "fantasise"], "Trước danh từ opportunity cần tính từ."),
    ],
    (23, 2): [
        (0.25, "Join us ___ Saturday, 12th October!", "on", ["in", "at", "for"], "on + ngày cụ thể."),
        ("end", "The festival offers a wide ___ of local food.", "variety", ["various", "vary", "variously"], "a wide variety of: nhiều loại khác nhau (collocation)."),
    ],
    # ---------- Bài 24 ----------
    (24, 1): [
        (0.45, "Which linking word usually begins the LAST sentence of a paragraph?", "Finally", ["Firstly", "Moreover", "For example"], "Finally / In conclusion báo hiệu câu kết."),
        ("end", "In a letter, “I look forward to hearing from you.” usually comes ___.", "at the end", ["at the beginning", "after the greeting", "before the date"], "Câu kết thư trang trọng, đứng trước lời chào cuối."),
    ],
    (24, 2): [
        (0.25, "In “I bought a new laptop. It is very light.”, the word “It” is a clue that this sentence comes ___.", "after the sentence about the laptop", ["before the sentence about the laptop", "at the very beginning", "in a different paragraph"], "Đại từ thay thế phải đứng sau danh từ mà nó thay thế."),
        ("end", "Arrange the dialogue: a. Sure, what time? b. Would you like to go to the cinema tonight? c. How about 7 p.m.?", "b-a-c", ["a-b-c", "c-a-b", "b-c-a"], "Lời mời (b) → đồng ý, hỏi giờ (a) → đề xuất giờ (c)."),
    ],
    # ---------- Bài 25 ----------
    (25, 1): [
        (0.45, "“Bamboo, ___, can be used to build houses.” Which option fits the blank?", "which grows very fast", ["it grows very fast", "grows very fast", "that grows very fast"], "Câu đã có động từ chính (can be used); chỗ trống giữa hai dấu phẩy cần mệnh đề quan hệ không xác định với which."),
        ("end", "“___ in many Asian countries, bamboo is a popular material.” Choose the best option.", "Found", ["It is found", "Finding", "Which is found"], "Cụm phân từ bị động (V3) mở đầu câu; câu đã có động từ chính is."),
    ],
    (25, 2): [
        (0.25, "If a sentence with a blank has NO main verb, the correct option must ___.", "contain a main verb", ["be a prepositional phrase", "be a relative clause", "start with a comma"], "Câu thiếu động từ chính thì đáp án phải bổ sung động từ chính."),
        ("end", "“Many people ___ bamboo because it is cheap and strong.” Choose the best option.", "choose", ["choosing", "to choose", "chosen"], "Câu thiếu động từ chính: chủ ngữ Many people + động từ chia thì (choose)."),
    ],
    # ---------- Bài 26 ----------
    (26, 1): [
        (0.45, "When you are not sure about a gap-fill question, the best strategy is to ___.", "mark it and come back after finishing the others", ["spend as long as needed on it", "leave it blank forever", "choose the longest option"], "Chiến lược ba vòng: làm câu dễ trước, đánh dấu câu khó và quay lại sau."),
        ("end", "Students are encouraged ___ their own ideas to the workshop.", "to bring", ["bring", "bringing", "brought"], "be encouraged to do sth."),
    ],
    (26, 2): [
        (0.25, "The workshop is open to students ___ are interested in science.", "who", ["which", "whose", "where"], "who thay cho danh từ chỉ người làm chủ ngữ."),
        ("end", "___ registered, you will receive a confirmation email.", "Once", ["Unless", "Although", "Despite"], "Once (một khi) + phân từ/mệnh đề chỉ thời gian; hợp nghĩa câu."),
    ],
    # ---------- Bài 27 ----------
    (27, 1): [
        (0.45, "Reading quickly to find a specific name, number or date is called ___.", "scanning", ["skimming", "summarising", "paraphrasing"], "Scanning: đọc lướt tìm chi tiết; skimming: đọc lướt lấy ý chính."),
        ("end", "“The project was postponed.” Which is the best paraphrase?", "The project was delayed.", ["The project was cancelled forever.", "The project was finished early.", "The project was started again."], "postpone = delay: hoãn lại."),
    ],
    (27, 2): [
        (0.25, "For a “NOT mentioned” question, you should ___.", "find the three options that ARE in the passage and eliminate them", ["choose the option you remember best", "read only the first paragraph", "pick the option with the most difficult words"], "Loại trừ ba phương án có trong bài; phương án còn lại là đáp án."),
        ("end", "“Bees are important because they pollinate many crops.” The word “they” refers to ___.", "bees", ["crops", "people", "gardens"], "Câu hỏi quy chiếu: they thay cho danh từ số nhiều đứng trước (bees)."),
    ],
    # ---------- Bài 28 ----------
    (28, 1): [
        (0.45, "“The author implies that …” is a question about ___.", "inference", ["vocabulary", "reference", "detail"], "imply / infer / suggest: câu hỏi suy luận."),
        ("end", "To choose where to insert a sentence, the strongest clue is usually ___.", "a linking word or pronoun that connects to the sentence before or after", ["the length of the sentence", "the first word of the paragraph", "the number of commas"], "Từ nối, đại từ, từ thay thế là manh mối chèn câu."),
    ],
    (28, 2): [
        (0.25, "Words like “sceptical” and “critical” show that the author's attitude is ___.", "doubtful or negative", ["enthusiastic", "neutral", "amused"], "sceptical: hoài nghi; critical: phê phán."),
        ("end", "A good summary of a passage should ___.", "cover the main ideas of the whole passage", ["repeat one small detail", "add the reader's own opinion", "copy the first sentence"], "Câu tóm tắt bao quát ý chính của toàn bài."),
    ],
    # ---------- Bài 29 ----------
    (29, 1): [
        (0.45, "The English graduation exam (from 2025) has ___ questions in ___ minutes.", "40 / 50", ["50 / 60", "40 / 60", "50 / 90"], "Đề thi tốt nghiệp THPT môn Tiếng Anh từ 2025: 40 câu, 50 phút."),
        ("end", "Which question type asks for the word OPPOSITE in meaning?", "antonym question", ["synonym question", "reference question", "inference question"], "OPPOSITE: câu hỏi trái nghĩa."),
    ],
    (29, 2): [
        (0.25, "After finishing a practice test, the most useful thing to do is ___.", "review your mistakes and note the reasons", ["check only your score", "start another test immediately", "memorise the answer key"], "Sau khi làm đề: rà lỗi sai và ghi lại nguyên nhân."),
        ("end", "All students ___ take the mock exam must register before Friday.", "who", ["which", "whose", "whom"], "who làm chủ ngữ cho take, thay cho students."),
    ],
    # ---------- Bài 30 ----------
    (30, 1): [
        (0.45, "Not until he failed the test ___ how important revision was.", "did he realise", ["he realised", "he did realise", "realised he"], "Not until … + đảo ngữ: did + S + V."),
        ("end", "In a question with EXCEPT, the correct answer is the option that is ___.", "NOT true or NOT mentioned", ["true", "mentioned twice", "the longest"], "EXCEPT / NOT: chọn phương án không đúng hoặc không được nhắc đến."),
    ],
    (30, 2): [
        (0.25, "No sooner had we arrived ___ it started to rain.", "than", ["when", "that", "then"], "No sooner … than: vừa mới … thì."),
        ("end", "The final review session will take place ___ Saturday morning.", "on", ["in", "at", "for"], "on + thứ/ngày cụ thể (kể cả on Saturday morning)."),
    ],
}


def secs(s):
    m, x = s.split(":")
    return int(m) * 60 + int(x)


def at_of(spec, dur):
    if spec == "end":
        return dur - 8
    if spec < 1:
        return round(dur * spec)
    return spec


def build():
    rnd = random.Random(2026)
    lessons = []
    for bai, name, topic, parts in VIDEOS:
        for pi, (yt, length) in enumerate(parts, 1):
            dur = secs(length)
            qs = []
            for qi, (spec, text, right, wrong, explain) in enumerate(Q[(bai, pi)], 1):
                opts = [right] + wrong
                rnd.shuffle(opts)
                qs.append({"id": f"q{qi}", "at": at_of(spec, dur), "text": text, "options": opts,
                           "answer": opts.index(right), "explain": explain})
            assert all(q["at"] < dur - 2 for q in qs), (bai, pi)
            assert [q["at"] for q in qs] == sorted(q["at"] for q in qs), (bai, pi)
            lessons.append({
                "id": f"anh-ot-b{bai:02d}-p{pi}", "type": "video", "group": "on-tap", "subjectId": "anh",
                "topicId": topic,
                "title": f"Bài {bai}. {name} (Phần {pi}/2)",
                "status": "published", "order": bai * 10 + pi, "youtube": yt, "duration": dur,
                "minWatch": 90, "minutes": round(dur / 60), "questions": qs,
            })
    topics = [{"id": k, "subjectId": "anh", "group": "on-tap", "name": v[0], "order": v[1]} for k, v in NEW_TOPICS.items()]
    out = {"title": "Ôn tập môn Tiếng Anh (Ôn thi tốt nghiệp THPT)",
           "source": "Danh sách phát “Ôn thi THPT - môn Tiếng Anh”, kênh YouTube @dayhocso8389",
           "topics": topics, "lessons": lessons}
    p = Path(__file__).resolve().parent.parent / "data" / "khoa-hoc" / "anh-on-tap.json"
    p.write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(p, len(lessons), "bài,", sum(len(l["questions"]) for l in lessons), "câu hỏi")


if __name__ == "__main__":
    build()
