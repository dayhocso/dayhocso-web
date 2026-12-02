/* Trên dayhocso.vn: nội dung bài do trang cha (trình phát khóa học) cung cấp.
   Khi xuất gói SCORM, tệp này được thay bằng window.LESSON = {...} của bài. */
try {
  if (!window.LESSON && window.parent && window.parent !== window) window.LESSON = window.parent.DHS_VIDEO_LESSON;
} catch (e) { /* khác tên miền */ }
