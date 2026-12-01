// Stand-in for the real message row: rows of varying height, like real messages. The check is
// about the list's layout, so it doesn't need the store, the user or the socket.
export default function MessageTab({ message, isFirstInGroup }) {
  const lines = 1 + (Number(String(message._id).slice(1)) % 4);
  return (
    <div
      id={message._id}
      className="rounded-lg bg-gray-200 p-2"
      style={{ margin: isFirstInGroup ? "8px 0 2px" : "2px 0" }}
    >
      {Array.from({ length: lines }, (_, i) => (
        <div key={i}>
          {message.content} line {i + 1}
        </div>
      ))}
    </div>
  );
}
