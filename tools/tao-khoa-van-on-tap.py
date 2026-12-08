# Khóa Ôn tập môn Ngữ văn: 54 bài Video SCORM từ danh sách phát "Ôn thi THPT - môn Ngữ văn" (kênh @dayhocso8389),
# 30 bài (Bài 1–24 hai phần, Bài 25–30 một phần), 7 chuyên đề; mỗi video 2 câu hỏi chặn, soạn theo nội dung slide.
# Mốc câu hỏi: ngay sau khi video giảng xong mục mà câu hỏi kiểm tra (cuối mục, tính bằng giây).
# Chạy: python3 tools/tao-khoa-van-on-tap.py → data/khoa-hoc/van-on-tap.json
import json, random
from pathlib import Path

TOPICS = [
    ("van-truyen", "Chuyên đề 1. Truyện và tiểu thuyết hiện đại", 1),
    ("van-tho", "Chuyên đề 2. Thơ hiện đại và kĩ năng phân tích thơ", 2),
    ("van-kich-ki", "Chuyên đề 3. Kịch, kí, nhật kí và văn bản thông tin", 3),
    ("van-nghi-luan", "Chuyên đề 4. Văn bản nghị luận và viết nghị luận xã hội", 4),
    ("van-dan-gian-trung-dai", "Chuyên đề 5. Văn học dân gian, trung đại và văn học 1930–1945", 5),
    ("van-tieng-viet", "Chuyên đề 6. Tiếng Việt và kĩ năng đọc hiểu", 6),
    ("van-luyen-de", "Chuyên đề 7. Kĩ năng viết và luyện đề", 7),
]
TOPIC_OF = {**{b: "van-truyen" for b in range(1, 6)}, **{b: "van-tho" for b in range(6, 11)},
            **{b: "van-kich-ki" for b in range(11, 15)}, **{b: "van-nghi-luan" for b in range(15, 18)},
            **{b: "van-dan-gian-trung-dai" for b in range(18, 22)}, **{b: "van-tieng-viet" for b in range(22, 26)},
            **{b: "van-luyen-de" for b in range(26, 31)}}

# (bài, tên bài, [(mã YouTube, thời lượng giây), …])
VIDEOS = [
    (1, "Khả năng lớn lao của tiểu thuyết (Xuân Tóc Đỏ cứu quốc – Vũ Trọng Phụng)", [("KEAZind_6-k", 553), ("BUlWvYi07Ps", 570)]),
    (2, "Nỗi buồn chiến tranh (Bảo Ninh) và ngôi kể hiện đại", [("uE0sEFeyoRg", 774), ("s2KXlpXdj8c", 739)]),
    (3, "Truyện ngắn hiện đại: Muối của rừng (Nguyễn Huy Thiệp)", [("XIXng2RgFJU", 660), ("BeWOOzUjqOg", 672)]),
    (4, "Tình huống truyện và yếu tố kì ảo: Chiếc thuyền ngoài xa (mở rộng)", [("o5s5iUF7iQg", 648), ("FHl95VJZmD0", 633)]),
    (5, "Viết bài văn nghị luận so sánh, đánh giá hai tác phẩm truyện", [("Y8tLTcA24qo", 524), ("_DXKgrpPmU0", 549)]),
    (6, "Những thế giới thơ: Cảm hoài và Tây Tiến (Quang Dũng)", [("BBa0XNI5c5c", 641), ("J6SW-f-scJA", 611)]),
    (7, "Thơ có yếu tố siêu thực: Đàn ghi ta của Lor-ca (Thanh Thảo)", [("VuMhCZu7o04", 555), ("qs-KfVSicu4", 609)]),
    (8, "Cấu tứ và hình ảnh thơ: Tiếng thu, Tự do, Mùa xuân chín", [("WZO17HnFAn4", 543), ("_ZrSJgbb9uo", 544)]),
    (9, "Kĩ năng phân tích cấu tứ, hình ảnh và ngôn ngữ thơ hiện đại", [("mtTsvDGGNxk", 454), ("r0kAKsAKc8o", 472)]),
    (10, "Viết bài văn nghị luận so sánh, đánh giá hai tác phẩm thơ", [("6WmvZVm4Ptg", 547), ("nepeojHNC3M", 567)]),
    (11, "Nghệ thuật trào phúng trong hài kịch: Nhân vật quan trọng (Gô-gôn)", [("tl8BU6EQ39Y", 568), ("Ih9GWe5Fa-w", 581)]),
    (12, "Phóng sự và hồi kí: Nghệ thuật ghi chép sự thật", [("zMn7xTVLxKM", 493), ("OqpUcyF6yGE", 496)]),
    (13, "Nhật kí và cái tôi tự sự: Nhật kí Đặng Thùy Trâm", [("HUj50X0NuHQ", 489), ("PcWo21k6XZ8", 466)]),
    (14, "Văn bản thông tin tổng hợp: Dữ liệu và phương tiện phi ngôn ngữ", [("XnF4GsOCu5o", 470), ("ctv-YvCDxNU", 436)]),
    (15, "Hồ Chí Minh: Tuyên ngôn Độc lập và phong cách chính luận", [("655fOclzP8w", 476), ("MibCANU0xOI", 474)]),
    (16, "Đọc hiểu văn bản nghị luận xã hội và nghị luận văn học", [("LYxkT_aI4hk", 367), ("JYN1eU5ECa0", 365)]),
    (17, "Viết bài văn nghị luận về một vấn đề liên quan đến tuổi trẻ", [("00evJtLjURA", 459), ("LI1q7QAwqKo", 428)]),
    (18, "Thần thoại, sử thi và truyện thơ dân gian", [("FujVlbIjF2w", 387), ("jzG6K5WUmgE", 377)]),
    (19, "Thơ Đường luật và thơ Nôm", [("_JgGi0jFpnY", 380), ("nuHSgFxtnKM", 349)]),
    (20, "Chữ người tử tù và Chí Phèo: Nhân vật điển hình và giá trị nhân đạo", [("IYIL1ZNSDuI", 408), ("OtSgKuI4TP0", 409)]),
    (21, "Bi kịch Vũ Như Tô và Thơ mới 1932–1945", [("fYaL2Ffm4cI", 333), ("x3hZNuGmOTE", 343)]),
    (22, "Các biện pháp tu từ thường gặp trong đề thi", [("c6PfyB1RC6U", 330), ("t3ia8NhWSL0", 336)]),
    (23, "Phương thức biểu đạt, phong cách ngôn ngữ và lỗi câu", [("ZkTJskj0_Ig", 335), ("nxB6KdAxWKw", 305)]),
    (24, "Trả lời câu hỏi đọc hiểu theo ba mức độ", [("tNVfd1qOB4c", 270), ("ITUWf4yu1jg", 316)]),
    (25, "Kĩ năng đọc hiểu ngữ liệu ngoài sách giáo khoa", [("Re5s9RDMwOk", 474)]),
    (26, "Kĩ năng viết đoạn văn nghị luận xã hội khoảng 200 chữ", [("LKssPx00PTI", 526)]),
    (27, "Kĩ năng viết bài văn nghị luận văn học với ngữ liệu mới", [("C-QC6zJvunk", 444)]),
    (28, "Luyện đề tổng hợp số 1 (cấu trúc 2025)", [("PFQcR3Nc7vA", 465)]),
    (29, "Luyện đề tổng hợp số 2 (ngữ liệu truyện)", [("DAxGy0_rOLY", 425)]),
    (30, "Luyện đề tổng hợp số 3 và chiến thuật phòng thi", [("P5sS_mFOkR8", 424)]),
]

# (bài, phần) → [(giây, câu hỏi, đáp án đúng, [3 phương án sai], lời giải)]; giây = cuối mục vừa giảng.
Q = {
    (1, 1): [
        (233, "Đoạn trích Xuân Tóc Đỏ cứu quốc được trích từ tiểu thuyết nào của Vũ Trọng Phụng?", "Số đỏ", ["Giông tố", "Vỡ đê", "Làm đĩ"], "Đoạn trích là chương XX của tiểu thuyết Số đỏ (1936)."),
        (476, "Tình huống trào phúng trong đoạn trích được xây dựng chủ yếu dựa trên điều gì?", "Nghịch lí: kẻ vô học, lưu manh lại được tôn vinh là “anh hùng cứu quốc”", ["Sự hiểu lầm giữa hai nhân vật chính diện", "Một bi kịch tình yêu không lối thoát", "Cuộc đấu tranh giai cấp gay gắt"], "Tiếng cười bật ra từ nghịch lí: Xuân Tóc Đỏ đánh thua lại được xã hội thượng lưu tung hô."),
    ],
    (1, 2): [
        (83, "Điểm nhìn trần thuật trong đoạn trích chủ yếu là điểm nhìn của ai?", "Người kể chuyện ngôi thứ ba, khách quan mà giễu cợt", ["Xuân Tóc Đỏ, xưng “tôi”", "Bà Phó Đoan, kể từ bên trong", "Đám đông khán giả, xưng “chúng tôi”"], "Người kể giấu mình, kể khách quan nhưng giọng điệu mỉa mai, giễu nhại."),
        (273, "Khi viết đoạn văn phân tích đoạn trích, sai lầm nào cần tránh?", "Kể lại diễn biến thay cho phân tích thủ pháp trào phúng", ["Trích dẫn ngắn chi tiết tiêu biểu", "Nêu ý nghĩa phê phán của tiếng cười", "Có câu mở và câu kết đoạn"], "Đoạn văn nghị luận phải phân tích nghệ thuật và ý nghĩa, không kể lại cốt truyện."),
    ],
    (2, 1): [
        (321, "Nhà văn Bảo Ninh, tác giả Nỗi buồn chiến tranh, có tên thật là gì?", "Hoàng Ấu Phương", ["Nguyễn Văn Bảo", "Hoàng Văn Ninh", "Lê Bảo Ninh"], "Bảo Ninh tên thật là Hoàng Ấu Phương, sinh năm 1952, từng chiến đấu ở Tây Nguyên."),
        (575, "Kết cấu phi tuyến tính trong Nỗi buồn chiến tranh có đặc điểm nào?", "Hiện tại và quá khứ đan xen theo dòng kí ức của nhân vật", ["Sự kiện kể đúng trình tự thời gian", "Mỗi chương kể về một nhân vật khác nhau, không liên quan", "Chỉ kể những gì diễn ra ở hiện tại"], "Thời gian bị đảo lộn, kí ức dẫn dắt mạch truyện; tác dụng: tái hiện chân thực tâm lí chấn thương."),
    ],
    (2, 2): [
        (208, "Trong dàn ý đoạn văn phân tích nhân vật Kiên, ý nào nêu đúng tâm trạng nhân vật?", "Kiên cô độc giữa thời bình, bị kí ức chiến tranh ám ảnh và viết để giải thoát", ["Kiên vui vẻ hòa nhập ngay với đời sống mới", "Kiên quên hết quá khứ chiến tranh", "Kiên căm ghét những người đồng đội cũ"], "Dàn ý: Kiên cô độc, bị kí ức đan xen ám ảnh, viết để giải thoát; nỗi buồn mang tính nhân bản."),
        (457, "Sai lầm nào thường gặp khi làm bài về Nỗi buồn chiến tranh?", "Đánh giá nỗi buồn trong tác phẩm là bi quan, tiêu cực", ["Phân biệt ngôi kể với điểm nhìn", "Gắn tác dụng với chi tiết cụ thể", "Viết đoạn văn trọn vẹn một đoạn"], "Nỗi buồn trong tác phẩm không bi lụy mà nhân bản, giúp thấu hiểu cái giá của chiến tranh."),
    ],
    (3, 1): [
        (279, "Điều gì khiến ông Diểu động lòng, tha cho con khỉ đực?", "Con khỉ cái liều mình quay lại đỡ con khỉ đực bị thương", ["Ông bị con khỉ tấn công", "Trời đổ mưa lớn, ông không mang được con khỉ về", "Người dân trong bản ngăn ông lại"], "Chứng kiến tình nghĩa của đôi khỉ, ông Diểu thức tỉnh, băng bó và tha cho con khỉ."),
        (499, "Nhan đề “Muối của rừng” mang ý nghĩa biểu tượng gì?", "Tinh túy, điềm lành, sự sống mà rừng ban tặng cho người biết yêu thương tự nhiên", ["Món muối người miền núi làm từ cây rừng", "Nỗi vất vả của người đi rừng", "Sự giận dữ của thiên nhiên"], "Nghĩa thực: tên dân gian của hoa tử huyền; nghĩa biểu tượng: tinh túy, điềm lành của rừng."),
    ],
    (3, 2): [
        (140, "Ý nào nêu đúng hành trình thức tỉnh của ông Diểu trong dàn ý đoạn văn?", "Hăm hở săn bắn → day dứt, động lòng → băng bó, tha con khỉ, thanh thản", ["Thương con khỉ → bắn chết con khỉ → hối hận", "Sợ rừng → bỏ về → quay lại săn tiếp", "Tha con khỉ → săn con khác → bị thương"], "Hành trình đi từ coi con vật là chiến lợi phẩm đến lòng trắc ẩn và sự thanh thản."),
        (398, "Sai lầm nào cần tránh khi phân tích Muối của rừng?", "Chỉ nêu nghĩa thực của hình ảnh, bỏ qua nghĩa biểu tượng", ["Đi từ nghĩa thực đến nghĩa biểu tượng", "Gắn chi tiết kì ảo với thông điệp", "Dẫn chứng thực tế cho nghị luận xã hội"], "Phân tích biểu tượng luôn đi từ nghĩa thực đến nghĩa biểu tượng."),
    ],
    (4, 1): [
        (236, "Nguyễn Minh Châu được xem là nhà văn có vai trò gì đối với văn học Việt Nam?", "Người “mở đường” cho văn học thời kì Đổi mới", ["Người khởi xướng phong trào Thơ mới", "Người viết Tuyên ngôn văn học hiện thực đầu tiên", "Nhà văn tiêu biểu của văn học trung đại"], "Sau 1980, ông chuyển sang cảm hứng thế sự, được xem là người mở đường cho văn học Đổi mới."),
        (469, "Chi tiết tấm ảnh ở cuối truyện Chiếc thuyền ngoài xa gợi ý nghĩa gì?", "Đằng sau cái đẹp nghệ thuật là hiện thực đời sống cần được thấu hiểu", ["Nghệ thuật hoàn toàn tách biệt với đời sống", "Phùng là nghệ sĩ không có tài", "Người đàn bà hàng chài muốn được nổi tiếng"], "Mỗi lần nhìn kĩ tấm ảnh, Phùng thấy người đàn bà bước ra: nghệ thuật không được xa rời con người."),
    ],
    (4, 2): [
        (133, "Tình huống truyện Chiếc thuyền ngoài xa thuộc loại tình huống nào?", "Tình huống nhận thức: nhân vật “vỡ lẽ” về nghệ thuật và cuộc đời", ["Tình huống hành động: nhân vật phải lựa chọn sống chết", "Tình huống tâm trạng: nhân vật chờ đợi người yêu", "Tình huống hài hước do nhầm lẫn danh tính"], "Hai phát hiện của Phùng và cuộc gặp ở tòa án giúp Phùng, Đẩu nhận thức lại cuộc đời."),
        (375, "Cách đánh giá nào về người đàn bà hàng chài là sai lầm thường gặp?", "Cho rằng chị nhu nhược, đáng trách", ["Chị thấu hiểu lẽ đời, giàu đức hi sinh", "Chị có vẻ đẹp khuất lấp sau vẻ ngoài thô kệch", "Chị chấp nhận đau khổ vì các con"], "Người đàn bà có vẻ đẹp khuất lấp: thấu hiểu, vị tha, hi sinh vì con."),
    ],
    (5, 1): [
        (224, "Tiêu chí nào KHÔNG thuộc các tiêu chí so sánh hai tác phẩm truyện được nêu trong bài?", "Số trang và giá bán của hai cuốn sách", ["Đề tài, chủ đề", "Nhân vật, tình huống", "Nghệ thuật kể: ngôi kể, điểm nhìn, giọng điệu"], "Bốn tiêu chí: đề tài – chủ đề, nhân vật – tình huống, nghệ thuật kể, thông điệp."),
        (409, "Khi lí giải sự khác biệt giữa hai tác phẩm, ta dựa vào đâu?", "Hoàn cảnh sáng tác, phong cách tác giả, quan niệm nghệ thuật, đặc trưng thể loại", ["Sở thích riêng của người đọc", "Số lượng nhân vật trong truyện", "Độ dài của nhan đề"], "Bốn căn cứ lí giải: hoàn cảnh, phong cách, quan niệm nghệ thuật, thể loại."),
    ],
    (5, 2): [
        (75, "So sánh Muối của rừng và Chiếc thuyền ngoài xa, điểm khác biệt về sự thức tỉnh của nhân vật là gì?", "Ông Diểu thức tỉnh đạo đức, lòng trắc ẩn; Phùng thức tỉnh nhận thức, cách nhìn đời", ["Cả hai đều thức tỉnh về tình yêu đôi lứa", "Ông Diểu thức tỉnh nhận thức nghệ thuật; Phùng thức tỉnh lòng trắc ẩn với loài vật", "Cả hai nhân vật không có sự thay đổi"], "Muối của rừng: quan hệ con người – tự nhiên; Chiếc thuyền ngoài xa: quan hệ nghệ thuật – đời sống."),
        (360, "Sai lầm nào thường gặp khi viết bài văn so sánh hai tác phẩm?", "Viết thành hai bài phân tích rời rạc, không đặt cạnh nhau", ["So sánh theo cùng tiêu chí", "Lí giải nguyên nhân giống, khác", "Đánh giá đóng góp riêng của mỗi tác phẩm"], "Bài so sánh phải đặt hai tác phẩm cạnh nhau theo cùng tiêu chí, có lí giải, không khen chê hơn kém."),
    ],
    (6, 1): [
        (266, "Bài thơ Cảm hoài của Đặng Dung được viết theo thể thơ nào?", "Thất ngôn bát cú Đường luật, chữ Hán", ["Lục bát", "Song thất lục bát", "Thơ tự do"], "Cảm hoài là thơ chữ Hán, thất ngôn bát cú Đường luật; nỗi lòng người anh hùng thất thế."),
        (498, "Chân dung người lính Tây Tiến được khắc họa với vẻ đẹp nào?", "Bi tráng: gian khổ mà oai hùng, hào hoa và sẵn sàng hi sinh", ["Bi lụy, yếu đuối, chán nản", "Hài hước, vô tư, không màng nguy hiểm", "Giàu có, sung túc"], "Ngoại hình khác thường, khí phách oai hùng, tâm hồn hào hoa, sự hi sinh bi tráng."),
    ],
    (6, 2): [
        (109, "Khi viết đoạn văn phân tích đoạn thơ, cách làm đúng là gì?", "Phân tích theo hình ảnh hoặc cặp câu, có trích dẫn ngắn và chỉ ra nghệ thuật", ["Chép lại toàn bộ đoạn thơ rồi diễn xuôi", "Chỉ nêu cảm xúc của người viết", "Kể lại hoàn cảnh sáng tác là đủ"], "Dàn ý: câu mở, phân tích hình ảnh/cặp câu có trích dẫn, nghệ thuật, khái quát cảm xúc, câu kết."),
        (348, "Hiểu thế nào về cảm hứng bi tráng trong Tây Tiến cho đúng?", "Cái bi (mất mát) gắn với cái tráng (hào hùng), không phải bi lụy, ủy mị", ["Nỗi buồn bi lụy, tuyệt vọng", "Niềm vui thuần túy, không có mất mát", "Sự châm biếm người lính"], "Hiểu bi tráng là bi lụy là sai lầm thường gặp."),
    ],
    (7, 1): [
        (231, "Gác-xi-a Lor-ca là ai?", "Nhà thơ, nhà viết kịch, nhạc sĩ thiên tài Tây Ban Nha, bị phát xít sát hại năm 1936", ["Nhà thơ Pháp viết bài Tự do", "Nhạc sĩ Việt Nam sáng tác bài Tây Tiến", "Danh họa người Ý thời Phục hưng"], "Lor-ca (1898–1936) gắn với An-đa-lu-xi-a, cây đàn ghi ta, bị sát hại tại Gra-na-đa."),
        (400, "Trong Đàn ghi ta của Lor-ca, hình ảnh tiếng đàn, cây đàn ghi ta biểu tượng cho điều gì?", "Nghệ thuật, tâm hồn, sinh mệnh của Lor-ca", ["Sự giàu có của Tây Ban Nha", "Một nhạc cụ dân tộc của Việt Nam", "Chiến thắng của phát xít"], "Cây đàn, tiếng đàn: nghệ thuật và sinh mệnh Lor-ca; dòng sông: ranh giới sống chết, sự giải thoát."),
    ],
    (7, 2): [
        (105, "Ý nào thể hiện sự bất tử của Lor-ca trong bài thơ?", "Nghệ thuật của Lor-ca sống mãi, vượt qua cái chết", ["Lor-ca trốn thoát khỏi phát xít", "Lor-ca từ bỏ nghệ thuật", "Cây đàn ghi ta bị đốt cháy hoàn toàn"], "Dàn ý: cái chết bi thảm qua tiếng đàn đứt lìa, nhưng nghệ thuật sống mãi, đó là sự bất tử."),
        (345, "Với hình ảnh siêu thực trong bài thơ, sai lầm thường gặp là gì?", "Cố giải thích theo nghĩa đen", ["Giải mã ý nghĩa biểu tượng", "Chú ý lời đề từ của bài thơ", "Gắn hình ảnh với cảm xúc"], "Hình ảnh siêu thực cần được giải mã theo nghĩa biểu tượng, không hiểu theo nghĩa đen."),
    ],
    (8, 1): [
        (232, "Cấu tứ bài Tiếng thu của Lưu Trọng Lư được tạo nên bởi yếu tố nào?", "Chuỗi câu hỏi tu từ “Em không nghe…?” trùng điệp", ["Phép liệt kê các mùa trong năm", "Lời kể về một câu chuyện tình", "Các con số chỉ thời gian"], "Bài thơ năm chữ, cấu tứ là chuỗi câu hỏi tu từ; hình ảnh trung tâm: con nai vàng ngơ ngác."),
        (421, "Bài Mùa xuân chín của Hàn Mặc Tử viết theo thể thơ nào?", "Bảy chữ", ["Năm chữ", "Lục bát", "Tự do"], "Mùa xuân chín: thể thơ bảy chữ, cấu tứ từ cảnh xuân rực rỡ đến nỗi nhớ bâng khuâng."),
    ],
    (8, 2): [
        (98, "Đoạn văn phân tích cấu tứ bài thơ cần chỉ ra điều gì?", "Yếu tố tạo cấu tứ và mạch vận động của cảm xúc qua các đoạn", ["Số chữ của từng dòng thơ", "Tiểu sử đầy đủ của nhà thơ", "Giá bán của tập thơ"], "Dàn ý: chỉ ra yếu tố tạo cấu tứ, phân tích mạch vận động, nêu tác dụng."),
        (298, "Sai lầm thường gặp khi làm bài về cấu tứ là gì?", "Nhầm cấu tứ với bố cục", ["Chỉ ra mạch vận động của tứ thơ", "Nêu tác dụng của cấu tứ", "Chú ý kết thúc bất ngờ của bài"], "Cấu tứ là ý tưởng, mạch tổ chức hình ảnh, cảm xúc; bố cục chỉ là sự chia phần."),
    ],
    (9, 1): [
        (182, "Bài thơ có các dòng với số chữ không đều, không theo luật thuộc thể thơ nào?", "Thơ tự do", ["Lục bát", "Song thất lục bát", "Thơ bảy chữ"], "Thơ tự do: số chữ các dòng không đều, không theo luật."),
        (331, "Hình ảnh tượng trưng trong thơ khác hình ảnh tả thực ở điểm nào?", "Gợi ý nghĩa sâu xa, vượt ra ngoài nghĩa thực", ["Luôn là hình ảnh thiên nhiên", "Chỉ xuất hiện trong thơ cổ", "Không có nghĩa gì"], "Hình ảnh tả thực cụ thể, gần gũi; hình ảnh tượng trưng gợi ý nghĩa sâu xa."),
    ],
    (9, 2): [
        (204, "Khi viết đoạn văn phân tích một bài thơ lạ, nên phân tích hình ảnh, chi tiết theo trình tự nào?", "Theo mạch cảm xúc của bài thơ", ["Theo thứ tự bảng chữ cái", "Từ dòng cuối lên dòng đầu", "Theo độ dài của từng câu"], "Dàn ý: phân tích hình ảnh, chi tiết theo mạch cảm xúc, chỉ ra nghệ thuật, khái quát chủ đề."),
        (327, "Phương thức biểu đạt chính của thơ trữ tình là gì?", "Biểu cảm", ["Thuyết minh", "Nghị luận", "Hành chính – công vụ"], "Nhầm phương thức biểu đạt chính là sai lầm thường gặp; thơ trữ tình chủ yếu biểu cảm."),
    ],
    (10, 1): [
        (223, "Cơ sở nào giúp đặt hai bài thơ cạnh nhau để so sánh?", "Cùng đề tài, cùng thể thơ, hình ảnh, cùng giai đoạn hoặc cùng cảm hứng", ["Cùng số trang trong sách giáo khoa", "Cùng một nhà xuất bản", "Hai tác giả cùng quê"], "Cơ sở so sánh: đề tài, thể thơ – hình ảnh, giai đoạn, cảm hứng."),
        (403, "Trong dàn ý bài văn so sánh hai bài thơ, luận điểm lí giải giống, khác thường đặt ở đâu?", "Sau khi phân tích điểm tương đồng và khác biệt", ["Ngay ở câu đầu mở bài", "Thay cho kết bài", "Không cần có luận điểm này"], "Thứ tự: tương đồng → khác biệt theo bình diện → lí giải, đánh giá → kết bài."),
    ],
    (10, 2): [
        (49, "Trong bảng so sánh mẫu, hai bài thơ về quê hương khác nhau về giọng điệu thế nào?", "Bài A vui tươi, ấm áp; bài B trầm lắng, bâng khuâng", ["Cả hai đều hào hùng", "Bài A trầm lắng; bài B vui tươi", "Cả hai đều châm biếm"], "Bảng so sánh theo cấu tứ, hình ảnh, giọng điệu, thông điệp."),
        (379, "Câu đánh giá nào nên tránh trong bài so sánh hai bài thơ?", "“Bài A hay hơn bài B”", ["“Mỗi bài thơ có một vẻ đẹp riêng”", "“Sở dĩ có sự khác biệt ấy là vì…”", "“Cả hai cùng thể hiện tình yêu quê hương”"], "Không khen chê hơn kém; đánh giá đóng góp riêng của mỗi tác phẩm."),
    ],
    (11, 1): [
        (234, "Tình huống kịch trong Quan thanh tra của Gô-gôn là gì?", "Quan lại một thị trấn nhầm một viên chức quèn là quan thanh tra", ["Một vị vua bị lật đổ", "Hai gia đình thù hận nhau", "Một nhà khoa học phát minh ra máy bay"], "Vở hài kịch năm hồi (1836), đề từ: “Mặt mình méo thì đừng trách gương”."),
        (415, "Lời nhân vật nói riêng với khán giả, các nhân vật khác coi như “không nghe thấy” gọi là gì?", "Bàng thoại", ["Đối thoại", "Độc thoại", "Chỉ dẫn sân khấu"], "Bàng thoại: nói riêng với khán giả; độc thoại: nói một mình, bộc lộ nội tâm."),
    ],
    (11, 2): [
        (344, "Thủ pháp trào phúng nào tiêu biểu trong đoạn trích Nhân vật quan trọng?", "Ngộ nhận, phóng đại, tương phản", ["Ẩn dụ, hoán dụ, nhân hóa", "Liệt kê, điệp ngữ, chơi chữ", "Đồng hiện, dòng ý thức"], "Tiếng cười từ ngộ nhận (nhầm thanh tra), phóng đại (khoác lác), tương phản."),
        (482, "Trong nghị luận xã hội về thói khoác lác, ý phản đề đúng là gì?", "Tự tin giới thiệu bản thân đúng mực không phải là khoác lác", ["Ai giới thiệu về mình cũng là khoác lác", "Khoác lác giúp con người thành công", "Không nên nói về bản thân bao giờ"], "Phản đề phân biệt khoác lác với sự tự tin chính đáng."),
    ],
    (12, 1): [
        (180, "Thể kí nào nhớ lại quá khứ của chính người viết, có độ lùi thời gian?", "Hồi kí", ["Phóng sự", "Nhật kí", "Tùy bút"], "Hồi kí nhớ lại quá khứ của mình; phóng sự điều tra sự việc thời sự; nhật kí ghi hằng ngày."),
        (378, "Dấu hiệu nào cho thấy tính xác thực của văn bản kí?", "Thời gian, địa điểm cụ thể, nhân vật có thật, số liệu, tư liệu", ["Có nhiều yếu tố kì ảo", "Nhân vật là thần linh", "Kết thúc có hậu"], "Tính xác thực thể hiện qua thời gian, địa điểm, nhân vật thật, số liệu và lời khẳng định của tác giả."),
    ],
    (12, 2): [
        (264, "Khi phân tích một chi tiết đắt giá trong văn bản kí, cần nêu được gì?", "Ý nghĩa của chi tiết về sự thật, con người, cảm xúc và nét nghệ thuật của kí", ["Chi tiết đó có thật hay không", "Số chữ của chi tiết", "Tên nhà xuất bản"], "Dàn ý: mô tả chi tiết trong ngữ cảnh, ý nghĩa, nghệ thuật (tính xác thực, giọng kể, cái tôi)."),
        (394, "Ý phản đề phù hợp khi bàn về giữ gìn kí ức, truyền thống là gì?", "Giữ gìn truyền thống không phải là bảo thủ, từ chối đổi mới", ["Truyền thống không có giá trị gì", "Chỉ người già mới cần giữ truyền thống", "Nên quên quá khứ để sống hiện tại"], "Phản đề giúp bài nghị luận toàn diện, tránh cực đoan."),
    ],
    (13, 1): [
        (182, "Đặc trưng nào là của thể nhật kí?", "Ghi theo ngày, viết cho mình, thành thật, cái tôi là trung tâm", ["Viết cho đông đảo công chúng đọc ngay", "Kể chuyện thần linh", "Chỉ dùng số liệu thống kê"], "Nhật kí ghi theo ngày, riêng tư, cái tôi tự sự, ngôn ngữ tự bạch."),
        (384, "Ngôn ngữ tự bạch trong Nhật kí Đặng Thùy Trâm thường dùng kiểu câu nào?", "Câu hỏi tu từ, câu cảm thán, lời tự nhắc với chính mình", ["Câu mệnh lệnh hành chính", "Thuật ngữ khoa học", "Câu đối thoại kịch"], "Xưng hô với chính mình, câu hỏi tu từ, câu cảm thán, đan xen kể và cảm."),
    ],
    (13, 2): [
        (215, "Đoạn văn phân tích tâm trạng trong một trang nhật kí cần bám vào yếu tố nào?", "Hoàn cảnh viết, diễn biến tâm trạng qua từ ngữ tự bạch, nghệ thuật ngôi thứ nhất", ["Tiểu sử của người đọc", "Giá trị kinh tế của cuốn nhật kí", "Các nhân vật thần thoại"], "Dàn ý: hoàn cảnh, diễn biến tâm trạng, nghệ thuật, vẻ đẹp tâm hồn."),
        (313, "Phản đề phù hợp khi bàn về lí tưởng sống của tuổi trẻ là gì?", "Phê phán lối sống không mục tiêu và lí tưởng xa rời thực tế", ["Tuổi trẻ không cần lí tưởng", "Lí tưởng chỉ dành cho người nổi tiếng", "Lí tưởng là kiếm thật nhiều tiền"], "Lí tưởng là mục đích sống cao đẹp; phản đề phê phán sống không mục tiêu hoặc ảo tưởng."),
    ],
    (14, 1): [
        (182, "Phương thức biểu đạt chính của văn bản thông tin tổng hợp là gì?", "Thuyết minh (kết hợp tự sự, miêu tả, nghị luận)", ["Biểu cảm", "Hành chính – công vụ", "Tự sự thuần túy"], "Văn bản thông tin cung cấp thông tin chính xác, khách quan; thuyết minh là chính."),
        (299, "Bước đầu tiên khi đọc một biểu đồ là gì?", "Đọc tên biểu đồ, đơn vị và nguồn", ["Tìm ngay giá trị lớn nhất", "Rút ra kết luận", "Bỏ qua biểu đồ, chỉ đọc chữ"], "5 bước: tên – đơn vị – nguồn; đối tượng so sánh; lớn nhất, nhỏ nhất, xu hướng; đối chiếu văn bản; kết luận."),
    ],
    (14, 2): [
        (157, "Yếu tố nào giúp đánh giá độ tin cậy của văn bản thông tin?", "Nguồn dẫn, ý kiến chuyên gia, số liệu cụ thể", ["Nhan đề dài", "Nhiều câu cảm thán", "Hình ảnh đẹp"], "Độ tin cậy dựa vào nguồn, chuyên gia, số liệu; hạn chế: mẫu khảo sát nhỏ, thiếu nguồn."),
        (298, "Ý phản đề phù hợp khi bàn về cân bằng mạng xã hội và đọc sách là gì?", "Mạng xã hội cũng là kênh học tập nếu dùng đúng cách", ["Phải cấm hoàn toàn mạng xã hội", "Đọc sách là vô ích", "Chỉ người lớn mới cần đọc sách"], "Phản đề nhìn nhận mặt tích cực của mạng xã hội khi dùng hợp lí."),
    ],
    (15, 1): [
        (190, "Tác phẩm nào thuộc văn chính luận của Hồ Chí Minh?", "Lời kêu gọi toàn quốc kháng chiến", ["Vi hành", "Nhật kí trong tù", "Những trò lố hay là Va-ren và Phan Bội Châu"], "Văn chính luận: Tuyên ngôn Độc lập, Lời kêu gọi toàn quốc kháng chiến; Vi hành là truyện; Nhật kí trong tù là thơ."),
        (332, "Phần mở đầu Tuyên ngôn Độc lập dẫn hai bản tuyên ngôn nào làm cơ sở pháp lí?", "Tuyên ngôn Độc lập của Mỹ và Tuyên ngôn Nhân quyền và Dân quyền của Pháp", ["Hiến pháp Anh và Hiến pháp Nhật", "Tuyên ngôn của Liên Hợp Quốc và của Nga", "Bình Ngô đại cáo và Hịch tướng sĩ"], "Cơ sở pháp lí: dẫn hai bản tuyên ngôn của Mỹ (1776) và Pháp (1791)."),
    ],
    (15, 2): [
        (110, "Vấn đề bao trùm cả văn bản nghị luận được gọi là gì?", "Luận đề", ["Luận điểm", "Lí lẽ", "Bằng chứng"], "Luận đề bao trùm văn bản; luận điểm là ý lớn từng phần; lí lẽ, bằng chứng làm sáng tỏ luận điểm."),
        (328, "Đoạn văn phân tích nghệ thuật lập luận cần chỉ ra những gì?", "Cách lập luận (lí lẽ), sức thuyết phục của bằng chứng, ngôn ngữ và giọng điệu", ["Tiểu sử tác giả và năm sinh", "Số câu trong đoạn trích", "Cảm xúc riêng của người viết là đủ"], "Dàn ý: lí lẽ, bằng chứng, ngôn ngữ – giọng điệu, đánh giá hiệu quả."),
    ],
    (16, 1): [
        (172, "Thứ tự “từ lớn đến nhỏ” trong cấu trúc lập luận là gì?", "Luận đề → luận điểm → lí lẽ → bằng chứng", ["Bằng chứng → lí lẽ → luận đề → luận điểm", "Luận điểm → luận đề → bằng chứng → lí lẽ", "Lí lẽ → luận đề → luận điểm → bằng chứng"], "Luận đề bao trùm, luận điểm triển khai, lí lẽ và bằng chứng làm sáng tỏ."),
        (275, "Để nhận ra thái độ của tác giả văn bản nghị luận, cần chú ý điều gì?", "Từ ngữ đánh giá, kiểu câu và cách chọn bằng chứng", ["Độ dài văn bản", "Số đoạn văn", "Phông chữ"], "Cách trả lời: gọi tên thái độ và dẫn từ ngữ thể hiện."),
    ],
    (16, 2): [
        (269, "Với câu hỏi “Em có đồng tình với ý kiến … không?”, bước đầu tiên là gì?", "Nêu rõ quan điểm: đồng tình, không đồng tình hoặc đồng tình một phần", ["Chép lại ý kiến trong ngữ liệu", "Kể một câu chuyện dài", "Nêu bài học trước"], "Khung trả lời: quan điểm rõ → lí lẽ 1 + dẫn chứng → lí lẽ 2 → câu chốt bài học."),
        (295, "Sai lầm nào thường gặp khi đọc hiểu văn bản nghị luận?", "Nhầm luận đề với nhan đề hoặc với một luận điểm", ["Chỉ ra dấu hiệu của thao tác lập luận", "Nêu quan điểm ngay từ đầu câu vận dụng", "Phân biệt chứng minh với phân tích"], "Cần phân biệt luận đề (bao trùm) với nhan đề và luận điểm."),
    ],
    (17, 1): [
        (171, "Đề “Sống ảo, áp lực đồng trang lứa ở người trẻ” thuộc dạng đề nào?", "Hiện tượng đời sống", ["Tư tưởng, đạo lí", "Nghị luận văn học", "Thuyết minh"], "Các dạng: tư tưởng đạo lí; hiện tượng đời sống; vấn đề từ văn bản đọc hiểu; đề hai chiều."),
        (336, "Dàn ý đề hiện tượng đời sống gồm những phần nào ở thân bài?", "Thực trạng, nguyên nhân, tác động, giải pháp và bài học", ["Tiểu sử tác giả, hoàn cảnh sáng tác", "Đề tài, cấu tứ, giọng điệu", "Chỉ cần nêu cảm xúc cá nhân"], "Thực trạng (số liệu, ví dụ) → nguyên nhân → tác động → giải pháp, bài học."),
    ],
    (17, 2): [
        (158, "Phần giải thích trong bài nghị luận xã hội nhằm mục đích gì?", "Làm rõ khái niệm, ý nghĩa của vấn đề cần bàn", ["Kể lại cuộc đời một người nổi tiếng", "Kết luận vấn đề", "Đưa ra giải pháp"], "Giải thích giúp người đọc hiểu đúng vấn đề trước khi bàn luận."),
        (306, "Sai lầm nào thường gặp trong bài văn nghị luận xã hội?", "Dẫn chứng bịa, sai tên, sai số liệu", ["Có phản đề rõ ràng", "Bài học gắn với bản thân", "Luận điểm trả lời câu hỏi “vì sao”"], "Dẫn chứng phải chính xác; ngoài ra tránh lạc đề, phản đề sơ sài, bài học chung chung."),
    ],
    (18, 1): [
        (171, "Thể loại nào có nhân vật là thần, giải thích nguồn gốc vũ trụ, muôn loài?", "Thần thoại", ["Sử thi", "Truyện thơ", "Truyện cười"], "Thần thoại: nhân vật thần; sử thi: anh hùng đại diện cộng đồng; truyện thơ: kể chuyện bằng thơ."),
        (278, "Nhân vật anh hùng sử thi tiêu biểu của dân tộc Ê-đê là ai?", "Đăm Săn", ["Uy-lít-xơ", "Thạch Sanh", "Thánh Gióng"], "Đăm Săn (sử thi Ê-đê); Uy-lít-xơ là anh hùng trong Ô-đi-xê của Hô-me-rơ."),
    ],
    (18, 2): [
        (200, "Khi viết đoạn văn về vẻ đẹp nhân vật anh hùng sử thi, cần nêu hành động của nhân vật hướng tới điều gì?", "Vì cộng đồng, buôn làng", ["Vì danh lợi cá nhân", "Vì một mối tình riêng tư", "Vì sợ hãi thần linh"], "Anh hùng sử thi đại diện cộng đồng, được cộng đồng ngưỡng mộ, tôn vinh."),
        (289, "Ý phản đề phù hợp khi bàn về gìn giữ di sản văn hóa là gì?", "Gìn giữ không phải đóng khung, cần sáng tạo, làm mới", ["Di sản không cần gìn giữ", "Chỉ Nhà nước mới có trách nhiệm", "Nên thay di sản bằng văn hóa nước ngoài"], "Giải pháp: học, ghi chép, số hóa, lan tỏa di sản."),
    ],
    (19, 1): [
        (163, "Thơ thất ngôn bát cú Đường luật có bao nhiêu câu, mỗi câu mấy chữ?", "8 câu, mỗi câu 7 chữ", ["4 câu, mỗi câu 7 chữ", "8 câu, mỗi câu 5 chữ", "6 câu, mỗi câu 8 chữ"], "Bát cú: 8 câu × 7 chữ (đề, thực, luận, kết); tứ tuyệt: 4 câu × 7 chữ."),
        (291, "Nhà thơ nào được mệnh danh là “Bà chúa thơ Nôm”?", "Hồ Xuân Hương", ["Bà Huyện Thanh Quan", "Đoàn Thị Điểm", "Xuân Quỳnh"], "Hồ Xuân Hương dùng từ ngữ táo bạo, đậm chất dân gian trong thơ Nôm."),
    ],
    (19, 2): [
        (86, "Giá trị nhân đạo trong văn học trung đại thể hiện ở điều nào?", "Cảm thông với số phận người phụ nữ, khát vọng hạnh phúc, quyền sống", ["Ca ngợi chiến tranh xâm lược", "Đề cao lễ giáo khắt khe", "Chế giễu người lao động"], "Cảm thông, tố cáo bất công, trân trọng phẩm giá, khát vọng hạnh phúc."),
        (282, "Trong thơ thất ngôn bát cú, phép đối thường nằm ở cặp câu nào?", "Hai câu thực và hai câu luận (3–4, 5–6)", ["Hai câu đề (1–2)", "Hai câu kết (7–8)", "Câu 1 và câu 8"], "Nhầm vị trí phép đối (đối ở câu 1–2) là sai lầm thường gặp."),
    ],
    (20, 1): [
        (182, "Chữ người tử tù được viết bằng bút pháp nào?", "Lãng mạn: nhân vật phi thường, thủ pháp tương phản", ["Hiện thực phê phán: nhân vật đời thường bị tha hóa", "Siêu thực", "Phóng sự điều tra"], "Chữ người tử tù: lãng mạn; Chí Phèo: hiện thực, nhân vật điển hình."),
        (317, "Ý nghĩa của cảnh cho chữ trong Chữ người tử tù là gì?", "Cái đẹp, cái thiện chiến thắng cái xấu, cái ác", ["Sự sợ hãi của tử tù trước cái chết", "Viên quản ngục trừng phạt Huấn Cao", "Nghệ thuật thư pháp không còn giá trị"], "“Cảnh tượng xưa nay chưa từng có”: ngục tối mà cái đẹp ngời sáng, quản ngục khúm núm."),
    ],
    (20, 2): [
        (76, "Điểm chung về giá trị nhân đạo của Chữ người tử tù và Chí Phèo là gì?", "Trân trọng phẩm giá con người, tin vào thiên lương", ["Cùng tố cáo chiến tranh", "Cùng ca ngợi tình yêu đôi lứa", "Cùng phê phán lối sống thành thị"], "Huấn Cao: cái đẹp đi liền cái thiện; Chí Phèo: phát hiện bản chất lương thiện, đòi quyền làm người."),
        (272, "Khi so sánh Huấn Cao và Chí Phèo, nét khác biệt về bút pháp là gì?", "Huấn Cao: bút pháp lãng mạn; Chí Phèo: bút pháp hiện thực", ["Cả hai đều dùng bút pháp siêu thực", "Huấn Cao: hiện thực; Chí Phèo: lãng mạn", "Cả hai là nhân vật thần thoại"], "Dàn ý so sánh: vẻ đẹp lí tưởng (lãng mạn) và bi kịch (hiện thực), cùng niềm tin vào thiên lương."),
    ],
    (21, 1): [
        (166, "Đặc trưng của xung đột trong bi kịch là gì?", "Gay gắt, không thể hòa giải", ["Nhẹ nhàng, dễ giải quyết", "Chỉ là hiểu lầm hài hước", "Không có xung đột"], "Bi kịch: xung đột không thể hòa giải, kết thúc thường là cái chết, đổ vỡ, gợi thương cảm, thanh lọc."),
        (247, "Mâu thuẫn “muôn đời” trong Vũ Như Tô là gì?", "Khát vọng nghệ thuật thuần túy và lợi ích thiết thực của nhân dân", ["Nhân dân và quân xâm lược nước ngoài", "Vũ Như Tô và Đan Thiềm", "Người già và người trẻ"], "Mâu thuẫn cơ bản: nhân dân và hôn quân; mâu thuẫn muôn đời: nghệ thuật thuần túy và lợi ích nhân dân."),
    ],
    (21, 2): [
        (200, "Đoạn văn phân tích nhân vật bi kịch Vũ Như Tô cần nêu điều gì về nhân vật?", "Cả khát vọng đáng trân trọng lẫn sai lầm dẫn đến bi kịch", ["Chỉ khen tài năng của nhân vật", "Chỉ chê nhân vật là kẻ ác", "Chỉ kể lại kết cục"], "Dàn ý: khát vọng, phẩm chất; sai lầm, mâu thuẫn; kết cục và ý nghĩa thức tỉnh."),
        (271, "Sai lầm nào thường gặp khi bàn về Thơ mới 1932–1945?", "Coi Thơ mới chỉ là “buồn”, bỏ qua khát vọng sống", ["Gắn hình ảnh thơ với tâm trạng", "Nhận ra cái tôi trữ tình lãng mạn", "Chú ý khát vọng giao cảm với đời"], "Thơ mới có nỗi buồn nhưng cũng tha thiết yêu đời, khát vọng sống."),
    ],
    (22, 1): [
        (138, "Biện pháp nào thuộc nhóm tu từ cú pháp?", "Điệp cấu trúc", ["Ẩn dụ", "Hoán dụ", "Nhân hóa"], "Tu từ cú pháp: điệp ngữ, điệp cấu trúc, liệt kê, đảo ngữ, câu hỏi tu từ, đối."),
        (259, "Đảo ngữ có tác dụng chủ yếu gì?", "Nhấn mạnh, gợi hình bằng cách đưa vị ngữ, bổ ngữ lên trước", ["Kể đầy đủ các sự vật", "Lặp lại từ ngữ để tạo nhịp", "Hỏi để tìm câu trả lời"], "Đảo ngữ: đưa vị ngữ, bổ ngữ lên trước để nhấn mạnh, gợi hình."),
    ],
    (22, 2): [
        (129, "Trong câu “Sân trường hôm nay rộn rã đón khai giảng”, “sân trường” là biện pháp gì?", "Hoán dụ (chỉ thầy trò trong trường)", ["So sánh", "Nói quá", "Đảo ngữ"], "Hoán dụ dựa trên quan hệ gần gũi: nơi chốn chỉ người ở nơi đó."),
        (254, "Khi dùng biện pháp tu từ trong bài nghị luận, điều cần lưu ý là gì?", "Dùng vừa đủ, không lạm dụng, không sáo rỗng", ["Dùng càng nhiều càng tốt", "Chỉ dùng trong mở bài", "Không bao giờ dùng"], "Điệp cấu trúc, câu hỏi tu từ, so sánh giúp lí lẽ sinh động nhưng phải có liều lượng."),
    ],
    (23, 1): [
        (148, "Văn bản cung cấp tri thức khách quan về một sự vật thuộc phương thức biểu đạt nào?", "Thuyết minh", ["Biểu cảm", "Tự sự", "Nghị luận"], "Thuyết minh cung cấp tri thức khách quan; nghị luận bàn luận có luận điểm, lí lẽ."),
        (227, "Phong cách ngôn ngữ dùng thuật ngữ, chính xác, khách quan là phong cách nào?", "Khoa học", ["Nghệ thuật", "Sinh hoạt", "Báo chí"], "Sáu phong cách: sinh hoạt, nghệ thuật, báo chí, chính luận, khoa học, hành chính."),
    ],
    (23, 2): [
        (91, "Câu “Em thích hoa quả, cam và sách” mắc lỗi gì?", "Liệt kê sai cấp độ (lỗi logic)", ["Lỗi chính tả", "Thiếu chủ ngữ", "Dùng sai từ Hán Việt"], "“Hoa quả” bao hàm “cam”, lại đặt ngang “sách”: liệt kê sai cấp độ."),
        (235, "Câu trả lời “Phương thức biểu đạt chính là thơ lục bát” sai ở đâu?", "Nhầm thể loại (thể thơ) với phương thức biểu đạt", ["Sai chính tả từ “lục bát”", "Thiếu dấu chấm", "Câu quá ngắn"], "Lục bát là thể thơ, không phải phương thức biểu đạt."),
    ],
    (24, 1): [
        (116, "Câu hỏi mức nhận biết nên trả lời thế nào?", "Ngắn gọn, đúng thuật ngữ, trích chính xác và đủ số lượng", ["Viết thành một đoạn văn dài", "Nêu cảm nghĩ cá nhân", "Chỉ ghi “có” hoặc “không”"], "Mức nhận biết: 1 câu, đúng thuật ngữ, trích trong ngoặc kép, đủ số lượng; 2–3 phút."),
        (189, "Câu vận dụng “rút ra thông điệp” nên trình bày ra sao?", "Nêu một thông điệp và 2–3 câu lí giải", ["Liệt kê thật nhiều thông điệp", "Chép lại câu cuối ngữ liệu", "Chỉ nêu thông điệp, không lí giải"], "Mức vận dụng: 1 thông điệp + lí giải; độ dài 5–7 dòng; 6–7 phút."),
    ],
    (24, 2): [
        (158, "Mẫu câu mở đầu nào phù hợp với câu hỏi tác dụng của biện pháp tu từ?", "“Biện pháp … trong “…” có tác dụng: …”", ["“Theo em, bài thơ rất hay vì…”", "“Văn bản trên được viết theo thể…”", "“Em không đồng ý vì…”"], "Mẫu câu giúp trả lời đúng trọng tâm, không lạc ý."),
        (255, "Sai lầm nào thường gặp khi trả lời đọc hiểu?", "Chép lại ngữ liệu thay vì diễn đạt bằng lời mình", ["Nêu rõ quan điểm ở câu vận dụng", "Trả lời câu nhận biết ngắn gọn", "Câu thông hiểu có đủ ý"], "Ngoài ra: câu nhận biết viết dài, câu thông hiểu thiếu ý, câu vận dụng không rõ quan điểm."),
    ],
    (25, 1): [
        (190, "Thông điệp rút ra từ ngữ liệu cần đáp ứng yêu cầu nào?", "Xuất phát từ ngữ liệu, diễn đạt tích cực và có lí giải", ["Càng chung chung càng tốt (“sống tốt”)", "Không liên quan đến ngữ liệu", "Chép nguyên câu kết ngữ liệu"], "Thông điệp đúng hướng: từ ngữ liệu, câu khẳng định tích cực, lí giải vì sao quan trọng."),
        (409, "Sai lầm nào khi đọc ngữ liệu ngoài sách giáo khoa?", "Đọc một lần rồi làm ngay, bỏ qua nguồn trích và chú thích", ["Đọc nhiều lượt theo chiến thuật", "Chú ý nguồn trích", "Giải mã hình ảnh ẩn dụ"], "Chiến thuật 4 lượt đọc; nguồn trích là đầu mối quan trọng."),
    ],
    (26, 1): [
        (175, "Hình thức đoạn văn nghị luận xã hội khoảng 200 chữ cần đảm bảo điều gì?", "Một đoạn duy nhất, khoảng 180–220 chữ, không gạch đầu dòng", ["Chia thành nhiều đoạn có tiêu đề", "Viết dưới dạng gạch đầu dòng", "Dài khoảng 600 chữ"], "Một đoạn, lùi đầu dòng, không xuống dòng giữa chừng, dùng từ nối liên kết."),
        (360, "Trong đoạn văn mẫu về “việc tốt nhỏ”, phần phản đề nêu ý gì?", "Làm việc tốt không phải để khoe", ["Việc tốt nhỏ không có ý nghĩa", "Chỉ người giàu mới làm việc tốt", "Không nên giúp đỡ người lạ"], "Đoạn mẫu: mở đoạn, giải thích, bàn luận – dẫn chứng (dọn rác bãi biển), phản đề, bài học."),
    ],
    (27, 1): [
        (189, "Kĩ thuật “trích – phân – bình” trong bài nghị luận văn học nghĩa là gì?", "Dẫn chi tiết ngắn → chỉ ra nghệ thuật, nghĩa → nêu tác dụng, giá trị", ["Chép cả đoạn → kể lại → khen hay", "Tóm tắt → bình luận đời sống → kết", "Giới thiệu tác giả → năm sinh → tác phẩm"], "Trích ngắn, chính xác; phân tích nghệ thuật; bình tác dụng, cảm xúc, giá trị; nối ý mượt."),
        (329, "Khi phân tích câu kết của một bài thơ, cần làm nổi bật điều gì?", "Vai trò khép lại, nâng tầm cảm xúc, tư tưởng của bài", ["Số chữ của câu kết", "Câu kết luôn là câu buồn nhất", "Bỏ qua vì câu kết không quan trọng"], "Câu kết thường là nơi tứ thơ được mở khóa, kết tinh tư tưởng."),
    ],
    (28, 1): [
        (63, "Theo cấu trúc đề luyện tập 2025, phần viết bài văn nghị luận xã hội (~600 chữ) chiếm bao nhiêu điểm?", "4 điểm", ["2 điểm", "6 điểm", "3 điểm"], "Đọc hiểu 4 điểm; đoạn văn ~200 chữ 2 điểm; bài văn ~600 chữ 4 điểm."),
        (364, "Trong dàn ý bài văn về trách nhiệm của người trẻ với quê hương, ý phản đề là gì?", "Phê phán người rời quê thờ ơ, hoặc giữ quê một cách bảo thủ", ["Người trẻ không cần quan tâm quê hương", "Chỉ người già mới có trách nhiệm", "Quê hương không thay đổi"], "Dàn ý: giải thích, biểu hiện, ý nghĩa, phản đề, bài học hành động."),
    ],
    (29, 1): [
        (309, "Trong dàn ý về “lòng tốt không cần đáp lại”, ý phản đề hợp lí là gì?", "Lòng tốt cần sáng suốt; biết ơn vẫn là điều cần thiết", ["Không nên làm việc tốt", "Làm việc tốt phải đòi trả ơn", "Lòng tốt là yếu đuối"], "Bàn luận: giá trị nằm ở việc cho đi; phản đề: lòng tốt cần sáng suốt."),
        (348, "Cách sửa câu “Qua câu chuyện cho thấy lòng tốt rất là quan trọng” là gì?", "“Câu chuyện cho thấy lòng tốt rất quan trọng.”", ["“Qua câu chuyện cho thấy lòng tốt là rất là quan trọng.”", "“Qua câu chuyện, cho thấy rất là quan trọng.”", "Giữ nguyên vì câu đã đúng"], "Câu gốc thiếu chủ ngữ (“Qua…cho thấy”) và thừa từ “là”."),
    ],
    (30, 1): [
        (303, "Lời khuyên nào đúng cho đêm trước ngày thi?", "Ngủ đủ, không thức khuya ôn dồn", ["Thức trắng để ôn hết bài", "Học thuộc toàn bộ văn mẫu", "Đến phòng thi đúng giờ phát đề"], "Trước giờ thi: ngủ đủ, chuẩn bị dụng cụ, đến sớm 30 phút, giữ tâm lí ổn định."),
        (342, "Thứ tự làm bài hợp lí trong 120 phút là gì?", "Đọc hiểu → đoạn văn → bài văn, chừa 5 phút cuối soát lỗi", ["Bài văn trước, đọc hiểu sau cùng", "Viết đoạn văn trước khi đọc đề", "Làm câu khó trước, câu dễ để cuối"], "5 phút đầu đọc đề; đọc hiểu 25–30 phút; đoạn văn 25 phút; bài văn 55 phút; 5 phút soát lỗi."),
    ],
}


def build():
    rnd = random.Random(2026)
    lessons = []
    for bai, name, parts in VIDEOS:
        n = len(parts)
        for pi, (yt, dur) in enumerate(parts, 1):
            qs = []
            for qi, (at, text, right, wrong, explain) in enumerate(Q[(bai, pi)], 1):
                assert len(wrong) == 3 and right not in wrong, (bai, pi, qi)
                opts = [right] + wrong
                rnd.shuffle(opts)
                qs.append({"id": f"q{qi}", "at": at, "text": text, "options": opts, "answer": opts.index(right), "explain": explain})
            assert all(10 < q["at"] < dur - 2 for q in qs), (bai, pi)
            assert [q["at"] for q in qs] == sorted(q["at"] for q in qs), (bai, pi)
            lessons.append({
                "id": f"van-ot-b{bai:02d}-p{pi}", "type": "video", "group": "on-tap", "subjectId": "van",
                "topicId": TOPIC_OF[bai],
                "title": f"Bài {bai}. {name}" + (f" (Phần {pi}/{n})" if n > 1 else ""),
                "status": "published", "order": bai * 10 + pi, "youtube": yt, "duration": dur,
                "minWatch": 90, "minutes": round(dur / 60), "questions": qs,
            })
    topics = [{"id": k, "subjectId": "van", "group": "on-tap", "name": v, "order": o} for k, v, o in TOPICS]
    out = {"title": "Ôn tập môn Ngữ văn (Ôn thi tốt nghiệp THPT)",
           "source": "Danh sách phát “Ôn thi THPT - môn Ngữ văn”, kênh YouTube @dayhocso8389",
           "topics": topics, "lessons": lessons}
    p = Path(__file__).resolve().parent.parent / "data" / "khoa-hoc" / "van-on-tap.json"
    p.write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(p, len(lessons), "bài,", sum(len(l["questions"]) for l in lessons), "câu hỏi")


if __name__ == "__main__":
    build()
