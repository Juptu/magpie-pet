param([string]$Evidence)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase,System.Xaml,System.Web.Extensions
$references = @(
    [System.Windows.Window].Assembly.Location,
    [System.Windows.Media.Brushes].Assembly.Location,
    [System.Windows.Threading.Dispatcher].Assembly.Location,
    [System.Xaml.XamlReader].Assembly.Location,
    [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location,
    'System.dll', 'System.Core.dll'
)
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PetWindow.cs'), [Text.Encoding]::UTF8) + "`n" +
    [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Pet3D.cs'), [Text.Encoding]::UTF8)
Add-Type -TypeDefinition $source -ReferencedAssemblies $references
[PetWindow]::Run((Join-Path $PSScriptRoot 'cats.png'), $Evidence)
