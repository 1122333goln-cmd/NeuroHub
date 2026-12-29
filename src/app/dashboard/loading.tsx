export default function DashboardLoading() {
  return (
    <div className="container-page py-6 sm:py-10">
      {/* Заголовок страницы */}
      <div className="skeleton h-6 w-48" />

      {/* Силуэт карточек кабинета */}
      <div className="skeleton mt-6 h-10 w-full" />
      <div className="skeleton mt-5 h-28 w-full" />
      <div className="skeleton mt-5 h-40 w-full" />
    </div>
  );
}
