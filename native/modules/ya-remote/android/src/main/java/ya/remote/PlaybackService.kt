/* Keeps the app running while a YouTube video plays with the screen off or
 * another app in front (CLAUDE.md 30dq).
 *
 * Android freezes an app that has nothing in the foreground within seconds of
 * it leaving the screen, and the WebView's renderer is frozen with it. A
 * foreground service of the media-playback type is what a music app holds for
 * the same reason; this one plays nothing itself. Its notification is a media
 * one over RemoteModule's session, so the lock screen's play/pause reaches the
 * video the way a headset's keys already do.
 *
 * Started only from a screen the learner is looking at (Android refuses a
 * foreground service started from the background), stopped when the video
 * stops or its screen goes. The other half — the WebView not pausing the
 * video when it is hidden — is tools/patch_webview.mjs.
 */
package ya.remote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaStyleNotificationHelper

const val CHANNEL = "ya_playback"
const val NOTE_ID = 7741
const val EXTRA_TITLE = "title"

@UnstableApi
class PlaybackService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Ya"
    val note = build(title)
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      else startForeground(NOTE_ID, note)
    } catch (e: Exception) {
      // Refused (started too late, or the permission is missing): the video
      // plays on until Android freezes the app, as it did before.
      stopSelf()
    }
    return START_NOT_STICKY
  }

  private fun build(title: String): Notification {
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Playing", NotificationManager.IMPORTANCE_LOW).apply {
        setShowBadge(false)
      })
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val b = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(title)
      .setContentText("Ya")
      .setOngoing(true)
      .setSilent(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(open)
    val s = RemoteModule.session
    if (s != null) b.setStyle(MediaStyleNotificationHelper.MediaStyle(s))
    return b.build()
  }

  override fun onDestroy() {
    try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (e: Exception) {}
    super.onDestroy()
  }
}
