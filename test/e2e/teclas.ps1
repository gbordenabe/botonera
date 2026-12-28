# Aprieta teclas reales de Windows y devuelve en JSON qué ventana las tenía adelante.
# Con -Juego abre una ventana a pantalla completa que hace de juego y anota lo que le llega.
param([string]$Combos, [switch]$Juego, [int]$SostenerMs = 60)

Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
}
'@

$codigos = @{ Ctrl = 0x11; Shift = 0x10; Alt = 0x12; F6 = 0x75; F9 = 0x78; num4 = 0x64; '1' = 0x31; '2' = 0x32 }
$recibidas = New-Object System.Collections.ArrayList

# Con el código físico, como lo manda un teclado: el navegador lo usa para reconocer la tecla.
function Send-Tecla([byte]$tecla, [int]$soltar) {
  [Win]::keybd_event($tecla, [byte][Win]::MapVirtualKey($tecla, 0), $soltar, [UIntPtr]::Zero)
}
function Get-Titulo {
  $texto = New-Object System.Text.StringBuilder 256
  [void][Win]::GetWindowText([Win]::GetForegroundWindow(), $texto, 256)
  $texto.ToString()
}
function Wait-Ms([int]$ms) {
  $fin = [Environment]::TickCount + $ms
  while ([Environment]::TickCount -lt $fin) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 5 }
}

if ($Juego) {
  $ventana = New-Object System.Windows.Forms.Form
  $ventana.Text = 'Juego de prueba'
  $ventana.FormBorderStyle = 'None'
  $ventana.WindowState = 'Maximized'
  $ventana.TopMost = $true
  $ventana.KeyPreview = $true
  $ventana.BackColor = 'Black'
  $ventana.Add_KeyDown({ [void]$recibidas.Add($_.KeyCode.ToString()) })
  $ventana.Show()
  # Windows solo deja pasar al frente a quien recibió la última tecla: por eso el Alt suelto.
  Send-Tecla 0x12 0
  Send-Tecla 0x12 2
  [void][Win]::SetForegroundWindow($ventana.Handle)
  $ventana.Activate()
  Wait-Ms 300
  $recibidas.Clear()
}

$adelante = Get-Titulo
$esperada = if ($Juego) { 'Juego de prueba' } else { 'Botonera' }
if ($adelante -eq $esperada) {
  foreach ($combo in $Combos.Split(' ')) {
    $teclas = $combo.Split('+') | ForEach-Object { [byte]$codigos[$_] }
    foreach ($tecla in $teclas) { Send-Tecla $tecla 0 }
    # Mantener apretada una tecla la repite cada ~30 ms, igual que un teclado.
    $fin = [Environment]::TickCount + $SostenerMs
    while ([Environment]::TickCount -lt $fin) {
      Wait-Ms 30
      if ($SostenerMs -gt 100) { Send-Tecla @($teclas)[-1] 0 }
    }
    foreach ($tecla in $teclas) { Send-Tecla $tecla 2 }
    Wait-Ms 120
  }
}
if ($Juego) { $ventana.Close() }
@{ adelante = $adelante; recibidas = @($recibidas) } | ConvertTo-Json -Compress
