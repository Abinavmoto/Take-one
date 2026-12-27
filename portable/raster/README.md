# Blood software rasterizer

The raster package draws a Bloodline pen into a transparent RGBA8 frame. It uses the project's `bl` package and has no filesystem or network capabilities. It calls no foreign functions. The caller owns the frame and chooses how to encode it.

```blood
namespace demo

pub fn frame(t: f32) -> Vec<u8> fails { raster.Error } {
    let p = bl.pen([t, 5.0f32, 640.0f32, 360.0f32], [])
    p.shade(top:bl.rgb(0x101011), bottom:bl.rgb(0x25303a))
    p.circle(x:80.0+t*80.0, y:180.0, r:40.0, color:bl.rgb(0xff593d))
    p.text("TAKE ONE", x:320.0, y:70.0, size:36.0, align:.Center)
    raster.render(p)?
}
```

Pixels are stored top to bottom, left to right, with four bytes per pixel and straight alpha. Each dimension must be an integer between 1 and 8192. Call `p.fill` or `p.shade` at the beginning if the encoder requires an opaque background.

- Draws boxes, circles, lines with round caps, triangles, vertical gradients, radial glows and text. Geometry is clipped to the frame.
- Rounded box and circle edges grow inwards. Some edge pixels and glows differ from the macOS preview.
- Text uses a single 5 × 7 uppercase face. Use printable ASCII on one line. Lowercase maps to capitals. Use `raster.width(words, size, spacing)` for this face's layout.
- Images, videos, groups, box shadows, non-ASCII type and malformed text references return `raster.Error`. Inspect its `detail` field. Bloodline's existing 4096-shape limit applies before rendering.

Run `blood test raster --engine vm` and `blood test raster --engine native` inside the assembled workspace containing `bl` and `raster`.
