// Synthetic learning material and deterministic, unit-norm vectors.
// The vectors isolate ranking behavior without claiming Gemini accuracy.
export const evaluationCases = [
  { name: 'vn-factual', question: 'Hạn nộp bài thực hành là ngày nào?', k: 1, expected: ['Lịch học:0'], rows: [
    ['Lịch học', 'Hạn nộp bài thực hành là ngày 12 tháng 5.', .86],
    ['Thông báo', 'Hạn mượn sách thư viện là ngày 18 tháng 5.', .50]
  ]},
  { name: 'vn-concept-multi-chunk', question: 'Vì sao nước bay hơi nhanh hơn khi nhiệt độ tăng?', k: 2, expected: ['Vật lý:0', 'Vật lý:1'], rows: [
    ['Vật lý', 'Khi nhiệt độ tăng, động năng trung bình của phân tử nước tăng.', .87],
    ['Vật lý', 'Phân tử có đủ động năng thoát khỏi mặt chất lỏng. Đó là bay hơi.', .81],
    ['Hóa học', 'Nước muối đông đặc ở nhiệt độ thấp hơn nước tinh khiết.', .44]
  ]},
  { name: 'english', question: 'Which process allows wind turbines to produce electricity?', k: 1, expected: ['Energy lesson:0'], rows: [
    ['Energy lesson', 'The generator converts the turbine’s mechanical rotation into electricity.', .84],
    ['Weather lesson', 'Wind speed is measured using an anemometer.', .42]
  ]},
  { name: 'multiple-sources', question: 'Hai nguồn nêu điều kiện gì để cây quang hợp?', k: 2, expected: ['Sinh học:0', 'Thí nghiệm:0'], rows: [
    ['Sinh học', 'Cây xanh sử dụng ánh sáng để quang hợp.', .85],
    ['Thí nghiệm', 'Quang hợp cần khí carbon dioxide và nước.', .81],
    ['Đề cương', 'Hô hấp và quang hợp là hai chủ đề trong học kỳ.', .41]
  ]},
  { name: 'partial', question: 'Học phí và thời điểm nộp bài là gì?', k: 1, expected: ['Lịch học:0'], rows: [
    ['Lịch học', 'Nộp bài trước 17 giờ ngày 12 tháng 5.', .80],
    ['Thông báo', 'Tuần sau lớp sinh hoạt vào thứ tư.', .29]
  ]},
  { name: 'no-answer', question: 'Dân số sao Hỏa là bao nhiêu?', k: 3, expected: [], rows: [
    ['Vật lý', 'Sóng âm cần môi trường để truyền.', .14],
    ['Sinh học', 'Hô hấp diễn ra trong tế bào.', .13]
  ]},
  { name: 'formula', question: 'Công thức R = U/I của định luật Ohm là gì?', k: 1, expected: ['Định luật:0'], rows: [
    ['Tổng quan', 'Nhiều công thức điện học dùng để tính mạch điện.', .65],
    ['Định luật', 'Công thức R = U/I của định luật Ohm dùng để tính điện trở.', .52]
  ]},
  { name: 'technical-id', question: 'What does code BIO102 mean?', k: 1, expected: ['Subject codes:0'], rows: [
    ['General FAQ', 'A course code identifies a subject and year level.', .70],
    ['Subject codes', 'Code BIO102: Introduction to Genetics.', .56]
  ]},
  { name: 'conflicting', question: 'Hai tài liệu công bố lịch thí nghiệm lúc nào?', k: 2, expected: ['Lịch A:0', 'Lịch B:0'], rows: [
    ['Lịch A', 'Buổi thí nghiệm bắt đầu lúc 8 giờ thứ hai.', .87],
    ['Lịch B', 'Buổi thí nghiệm bắt đầu lúc 9 giờ thứ hai.', .85],
    ['Lịch C', 'Phòng thí nghiệm mở cửa cho nhóm khác.', .40]
  ]},
  { name: 'duplicates', question: 'Đọc tế bào và nhân tế bào trong hai phần của tài liệu.', k: 2, expected: ['Bài 1:0', 'Bài 2:0'], rows: [
    ['Bài 1', 'Tế bào là đơn vị cấu trúc của cơ thể sống.', .94],
    ['Bản sao', 'Tế bào là đơn vị cấu trúc của cơ thể sống.', .91],
    ['Bài 2', 'Nhân tế bào chứa phần lớn vật liệu di truyền.', .83]
  ]}
];

export const fixtureVector = (cosine = 1, dimensions = 128) =>
  [cosine, Math.sqrt(1 - cosine * cosine), ...Array(dimensions - 2).fill(0)];
