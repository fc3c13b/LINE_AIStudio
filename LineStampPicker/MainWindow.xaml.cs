using System.Collections.ObjectModel;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

namespace StickerCutter;

public partial class MainWindow : Window
{
    private const string SettingsFolder = "StickerCutter";
    private readonly ObservableCollection<StickerItem> _items = [];
    private BitmapSource? _source;
    private string _outputFolder;

    public MainWindow()
    {
        InitializeComponent();
        StickerList.ItemsSource = _items;
        _outputFolder = LoadOutputFolder();
        OutputFolderText.Text = _outputFolder;
    }

    private void Paste_Click(object sender, RoutedEventArgs e)
    {
        if (!Clipboard.ContainsImage())
        {
            StatusText.Text = "クリップボードに画像がありません。画像をコピーしてからもう一度試してください。";
            return;
        }
        _source = Clipboard.GetImage();
        if (_source is null) return;
        SplitAndRecognize();
    }

    private void Split_Click(object sender, RoutedEventArgs e) => SplitAndRecognize();

    private async void SplitAndRecognize()
    {
        if (_source is null)
        {
            StatusText.Text = "先に画像を貼り付けてください。";
            return;
        }
        if (!int.TryParse(ColumnsBox.Text, out var columns) || columns < 1 || columns > 20 ||
            !int.TryParse(RowsBox.Text, out var rows) || rows < 1 || rows > 50)
        {
            StatusText.Text = "列と行には1以上の数値を入力してください。";
            return;
        }

        _items.Clear();
        var width = _source.PixelWidth;
        var height = _source.PixelHeight;
        for (var row = 0; row < rows; row++)
        for (var column = 0; column < columns; column++)
        {
            var x = (int)Math.Round(column * width / (double)columns);
            var y = (int)Math.Round(row * height / (double)rows);
            var right = (int)Math.Round((column + 1) * width / (double)columns);
            var bottom = (int)Math.Round((row + 1) * height / (double)rows);
            var crop = new CroppedBitmap(_source, new Int32Rect(x, y, right - x, bottom - y));
            crop.Freeze();
            _items.Add(new StickerItem { Preview = crop, Title = $"スタンプ_{row * columns + column + 1:00}" });
        }

        StatusText.Text = $"{_items.Count}枚に分割しました。タイトルを読み取っています…";
        await RecognizeTitlesAsync();
    }

    private async Task RecognizeTitlesAsync()
    {
        var engine = OcrEngine.TryCreateFromUserProfileLanguages();
        if (engine is null)
        {
            StatusText.Text = $"{_items.Count}枚に分割しました。WindowsのOCR言語機能が使えないため、タイトルを直接編集してください。";
            return;
        }
        var recognized = 0;
        foreach (var item in _items)
        {
            try
            {
                var text = await ReadTextAsync(item.Preview, engine);
                var name = MakeFileName(text);
                if (!string.IsNullOrWhiteSpace(name)) { item.Title = name; recognized++; }
            }
            catch { /* A single failed crop should never stop the review flow. */ }
        }
        StatusText.Text = $"{_items.Count}枚に分割しました。OCR候補を{recognized}件取得しました。保存前に必要なタイトルを修正してください。";
    }

    private static async Task<string> ReadTextAsync(BitmapSource source, OcrEngine engine)
    {
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(source));
        using var stream = new MemoryStream();
        encoder.Save(stream);
        stream.Position = 0;
        using var randomStream = new InMemoryRandomAccessStream();
        await randomStream.WriteAsync(stream.ToArray().AsBuffer());
        randomStream.Seek(0);
        var decoder = await BitmapDecoder.CreateAsync(randomStream);
        using var bitmap = await decoder.GetSoftwareBitmapAsync();
        var result = await engine.RecognizeAsync(bitmap);
        return string.Join(" ", result.Lines.Select(line => line.Text));
    }

    private void ChooseFolder_Click(object sender, RoutedEventArgs e)
    {
        using var dialog = new System.Windows.Forms.FolderBrowserDialog { Description = "スタンプPNGの保存先を選択してください", UseDescriptionForTitle = true };
        if (dialog.ShowDialog() != System.Windows.Forms.DialogResult.OK) return;
        _outputFolder = dialog.SelectedPath;
        SaveOutputFolder(_outputFolder);
        OutputFolderText.Text = _outputFolder;
    }

    private void Save_Click(object sender, RoutedEventArgs e)
    {
        if (_items.Count == 0) { StatusText.Text = "保存する画像がありません。先に画像を貼り付けてください。"; return; }
        try
        {
            Directory.CreateDirectory(_outputFolder);
            var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in _items)
            {
                var baseName = MakeFileName(item.Title);
                if (string.IsNullOrWhiteSpace(baseName)) baseName = "スタンプ";
                var candidate = baseName;
                var index = 2;
                while (!used.Add(candidate) || File.Exists(Path.Combine(_outputFolder, candidate + ".png"))) candidate = $"{baseName}_{index++}";
                var encoder = new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(item.Preview));
                using var file = File.Create(Path.Combine(_outputFolder, candidate + ".png"));
                encoder.Save(file);
            }
            StatusText.Text = $"{_items.Count}枚を「{_outputFolder}」へ保存しました。";
        }
        catch (Exception ex) { StatusText.Text = $"保存できませんでした: {ex.Message}"; }
    }

    private static string MakeFileName(string text)
    {
        var cleaned = Regex.Replace(text ?? string.Empty, @"[\\/:*?\"<>|\r\n]+", " ");
        cleaned = Regex.Replace(cleaned, @"\s+", " ").Trim().Trim('.');
        return cleaned.Length <= 80 ? cleaned : cleaned[..80];
    }

    private static string LoadOutputFolder()
    {
        var file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), SettingsFolder, "output-folder.txt");
        return File.Exists(file) ? File.ReadAllText(file).Trim() : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "切り出しスタンプ");
    }
    private static void SaveOutputFolder(string folder)
    {
        var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), SettingsFolder);
        Directory.CreateDirectory(directory);
        File.WriteAllText(Path.Combine(directory, "output-folder.txt"), folder);
    }
}

public sealed class StickerItem : INotifyPropertyChanged
{
    private string _title = string.Empty;
    public required BitmapSource Preview { get; init; }
    public string Title { get => _title; set { _title = value; PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(Title))); } }
    public event PropertyChangedEventHandler? PropertyChanged;
}
