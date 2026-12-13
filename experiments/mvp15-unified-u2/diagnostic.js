const status = document.getElementById('status');
try {
  const response = await fetch('/summary');
  if (!response.ok) throw new Error('Summary unavailable');
  const data = await response.json();
  const fields = {
    ...data,
    byCell: Object.entries(data.byCell).map(([cell, population]) => `${cell} ${population}명`).join(' · '),
    metricGeometry: '공간 자료 미연결',
  };
  for (const [id, value] of Object.entries(fields)) {
    document.getElementById(id).textContent = String(value);
  }
  document.getElementById('summary').hidden = false;
  status.textContent = '읽기 전용 체크포인트';
} catch {
  status.textContent = '저장본 요약을 불러오지 못했습니다.';
}
