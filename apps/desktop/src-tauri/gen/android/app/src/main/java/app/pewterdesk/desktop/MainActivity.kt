package app.pewterdesk.desktop

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/**
 * The app's one window. Android 15 and later draw every app edge to edge, so
 * the system bars (the clock and battery at the top, the gesture handle at
 * the bottom) would sit over the page. Instead the page is laid out between
 * them: the content view is padded by the bars, the display cutout and the
 * keyboard, and the strips the bars sit on are painted in the theme's own
 * background, which the page reports (`PewterDeskBars.set`).
 */
class MainActivity : TauriActivity() {
  /** The theme's background until the page says which theme it's on. */
  private var barColor = Color.parseColor("#1d2528")

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
      )
      // The keyboard pushes the page up rather than covering the field typed in.
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
      WindowInsetsCompat.CONSUMED
    }
    paintBars()
  }

  override fun onWebViewCreate(webView: WebView) {
    // Only a colour comes in: nothing is read from the page or handed back.
    webView.addJavascriptInterface(Bars(), "PewterDeskBars")
  }

  /** The strips behind the bars, and their icons dark on a light theme. */
  private fun paintBars() {
    window.decorView.setBackgroundColor(barColor)
    val light = ColorUtils.calculateLuminance(barColor) > 0.5
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = light
      isAppearanceLightNavigationBars = light
    }
  }

  private inner class Bars {
    /** The page's background, as `#rrggbb`; anything else is ignored. */
    @JavascriptInterface
    fun set(color: String) {
      if (!Regex("^#[0-9a-fA-F]{6}$").matches(color)) return
      val parsed = Color.parseColor(color)
      runOnUiThread {
        barColor = parsed
        paintBars()
      }
    }
  }
}
