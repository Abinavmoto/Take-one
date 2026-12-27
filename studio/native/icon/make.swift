// This is a build step only. The editor does not launch Swift at runtime.
import AppKit
let src = URL(fileURLWithPath: CommandLine.arguments[1])
let dst = URL(fileURLWithPath: CommandLine.arguments[2])
guard let logo = NSImage(contentsOf: src),
      let surface = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
      let context = NSGraphicsContext(bitmapImageRep: surface) else {
    fatalError("Cannot read Take One mark or allocate icon")
}
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = context
NSColor(srgbRed:0.065, green:0.068, blue:0.076, alpha:1).setFill()
NSBezierPath(roundedRect:NSRect(x:92, y:92, width:840, height:840), xRadius:184, yRadius:184).fill()
logo.draw(in:NSRect(x:201, y:214, width:616, height:616))
NSGraphicsContext.restoreGraphicsState()
guard let data = surface.representation(using:.png, properties:[:]) else { fatalError("PNG encoding failed") }
try data.write(to:dst)
