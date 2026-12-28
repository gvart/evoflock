import CoreGraphics
import Foundation
let a = CommandLine.arguments, n = a.dropFirst(2).map { Double($0) ?? 0 }
func ev(_ t: CGEventType, _ x: Double, _ y: Double, _ b: CGMouseButton = .left, _ c: Int64 = 1) { let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: b)!; e.setIntegerValueField(.mouseEventClickState, value: c); e.post(tap: .cghidEventTap); usleep(60000) }
switch a[1] {
case "move": ev(.mouseMoved, n[0], n[1])
case "click": ev(.mouseMoved, n[0], n[1]); usleep(200000); ev(.leftMouseDown, n[0], n[1]); ev(.leftMouseUp, n[0], n[1])
case "right": ev(.mouseMoved, n[0], n[1]); usleep(200000); ev(.rightMouseDown, n[0], n[1], .right); ev(.rightMouseUp, n[0], n[1], .right)
case "double": ev(.mouseMoved, n[0], n[1]); usleep(200000); for c in 1...2 { ev(.leftMouseDown, n[0], n[1], .left, Int64(c)); ev(.leftMouseUp, n[0], n[1], .left, Int64(c)) }
case "drag": ev(.mouseMoved, n[0], n[1]); usleep(200000); ev(.leftMouseDown, n[0], n[1]); for i in 1...10 { let k = Double(i) / 10; ev(.leftMouseDragged, n[0] + (n[2] - n[0]) * k, n[1] + (n[3] - n[1]) * k) }; ev(.leftMouseUp, n[2], n[3])
case "key": for d in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(n[0]), keyDown: d)!.post(tap: .cghidEventTap); usleep(60000) }
case "bar": for w in CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as! [[String: Any]] where (w["kCGWindowLayer"] as? Int) == 25 { let b = w["kCGWindowBounds"] as! [String: Double]; let mine = (w["kCGWindowOwnerPID"] as? Int) == Int(n[0]); print(mine ? "MINE" : "OTHER", b["X"]!, b["Y"]!, b["Width"]!, b["Height"]!, w["kCGWindowOwnerName"] ?? "", w["kCGWindowName"] ?? "") }
default: break
}
