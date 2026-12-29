export default function ChatLoading() {
  return (
    <div className="container-page py-6">
      {/* Панель управления */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="skeleton h-10 w-full sm:w-72" />
        <div className="skeleton h-10 w-40" />
      </div>

      {/* Сетка чата и предпросмотра */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2 lg:gap-5">
        <div className="skeleton h-[54vh] min-h-[300px] rounded-2xl" />
        <div className="skeleton h-[54vh] min-h-[300px] rounded-2xl" />
      </div>
    </div>
  );
}
