# Custom desktop with aurora wallpaper
FROM ghcr.io/bytebot-ai/bytebot-desktop:edge

# Copy custom wallpaper
COPY wallpaper.jpg /usr/share/backgrounds/aurora.jpg

# Set wallpaper for XFCE desktop
RUN mkdir -p /etc/xdg/xfce4/xfconf/xfce-perchannel-xml && \
    echo '<?xml version="1.0" encoding="UTF-8"?>\n\
<channel name="xfce4-desktop" version="1.0">\n\
  <property name="backdrop" type="empty">\n\
    <property name="screen0" type="empty">\n\
      <property name="monitor0" type="empty">\n\
        <property name="workspace0" type="empty">\n\
          <property name="last-image" type="string" value="/usr/share/backgrounds/aurora.jpg"/>\n\
          <property name="image-style" type="int" value="5"/>\n\
        </property>\n\
      </property>\n\
      <property name="monitorVNC-0" type="empty">\n\
        <property name="workspace0" type="empty">\n\
          <property name="last-image" type="string" value="/usr/share/backgrounds/aurora.jpg"/>\n\
          <property name="image-style" type="int" value="5"/>\n\
        </property>\n\
      </property>\n\
    </property>\n\
  </property>\n\
</channel>' > /etc/xdg/xfce4/xfconf/xfce-perchannel-xml/xfce4-desktop.xml

# Also set it in the default user config
RUN mkdir -p /home/user/.config/xfce4/xfconf/xfce-perchannel-xml && \
    cp /etc/xdg/xfce4/xfconf/xfce-perchannel-xml/xfce4-desktop.xml /home/user/.config/xfce4/xfconf/xfce-perchannel-xml/ && \
    chown -R 1000:1000 /home/user/.config
