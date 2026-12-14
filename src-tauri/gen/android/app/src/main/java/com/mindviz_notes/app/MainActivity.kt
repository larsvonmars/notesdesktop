package com.mindviz_notes.app

import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Android host for the MindViz web app.
 *
 * The activity is edge-to-edge, then applies the real system-bar and camera
 * cutout insets as padding on the WebView container. That guarantees the web
 * content — and every fixed overlay inside it — starts below the clock, Wi-Fi
 * icon and camera notch, no matter when the page finishes loading. The padding
 * strip is painted with the same paper/charcoal colour as the app.
 *
 * It also owns the status/navigation bar icon contrast (which follows the app
 * theme, not just the system theme) and routes the system back gesture through
 * the web layer's back-handler stack.
 */
class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private var contentView: View? = null
  private var bridgeAttached = false

  /** Resolved appearance reported by the web theme provider. */
  private var appIsDark: Boolean? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      // Use the whole screen in landscape even when a camera cutout is present;
      // the insets listener keeps every side clear of it.
      window.attributes = window.attributes.apply {
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }

    contentView = findViewById<View>(android.R.id.content)
    applyChromeColor()
    applyBarIconAppearance()

    ViewCompat.setOnApplyWindowInsetsListener(
      contentView ?: window.decorView
    ) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      // Padding the container shrinks the WebView's viewport, so the page (and
      // fixed-position chrome such as the mobile tab bar) can never sit under
      // the status bar or a cutout.
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }
    (contentView ?: window.decorView).let { ViewCompat.requestApplyInsets(it) }

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val web = webView ?: findWebView(window.decorView)
        if (web == null) {
          finish()
          return
        }
        web.evaluateJavascript(
          "(function(){try{return !!(window.__mindvizBack && window.__mindvizBack())}catch(e){return false}})()"
        ) { result ->
          if (result != "true") {
            finish()
          }
        }
      }
    })

    window.decorView.post { captureWebView() }
  }

  override fun onResume() {
    super.onResume()
    applyChromeColor()
    applyBarIconAppearance()
    (contentView ?: window.decorView).let { ViewCompat.requestApplyInsets(it) }
    window.decorView.post { captureWebView() }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      applyBarIconAppearance()
      (contentView ?: window.decorView).let { ViewCompat.requestApplyInsets(it) }
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // Rotation can change the cutout side and the system-bar sizes.
    (contentView ?: window.decorView).let {
      ViewCompat.requestApplyInsets(it)
      it.post { ViewCompat.requestApplyInsets(it) }
    }
    applyChromeColor()
    applyBarIconAppearance()
  }

  private fun captureWebView() {
    if (webView == null) webView = findWebView(window.decorView)
    if (!bridgeAttached && webView != null) {
      // The web layer owns the theme (it can diverge from the system), so it
      // reports the resolved appearance back for the status/navigation bars.
      webView?.addJavascriptInterface(ThemeBridge(), "MindVizHost")
      bridgeAttached = true
    }
  }

  private inner class ThemeBridge {
    @JavascriptInterface
    fun setThemeDark(dark: Boolean) {
      runOnUiThread {
        appIsDark = dark
        applyChromeColor()
        applyBarIconAppearance()
      }
    }
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        findWebView(view.getChildAt(index))?.let { return it }
      }
    }
    return null
  }

  private fun isDark(): Boolean {
    appIsDark?.let { return it }
    return (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES
  }

  /** Paint the inset strip behind the transparent system bars. */
  private fun applyChromeColor() {
    val background = if (isDark()) Color.rgb(18, 20, 16) else Color.rgb(246, 245, 240)
    window.setBackgroundDrawable(ColorDrawable(background))
    contentView?.setBackgroundColor(background)
  }

  private fun applyBarIconAppearance() {
    val dark = isDark()
    WindowInsetsControllerCompat(window, window.decorView).apply {
      // Dark icons on the light paper strip, light icons on charcoal.
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
  }
}
