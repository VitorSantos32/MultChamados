$headers = @{
    'apikey' = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdwdGNkeXhscHJpZXZhd3VhZ2h0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5MDMyNDIsImV4cCI6MjA5NTQ3OTI0Mn0.CZHf70HsXNjC2CFZtxbF1gHt__kwsloj_cGIjjbnfC8'
    'Authorization' = 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdwdGNkeXhscHJpZXZhd3VhZ2h0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5MDMyNDIsImV4cCI6MjA5NTQ3OTI0Mn0.CZHf70HsXNjC2CFZtxbF1gHt__kwsloj_cGIjjbnfC8'
}
$url = 'https://gptcdyxlprievawuaght.supabase.co/rest/v1/tickets?select=id,title,description,status,priority,due_date,created_at,updated_at,created_by,target_department_id,assigned_to,creator:profiles!tickets_created_by_fkey(name,email),target_department:departments!tickets_target_department_id_fkey(name),assignee:profiles!tickets_assigned_to_fkey(name,email),support_departments:ticket_support_departments(department_id,department:departments(name))'

try {
    $response = Invoke-WebRequest -Uri $url -Headers $headers -Method Get -UseBasicParsing
    Write-Host "Status Code: $($response.StatusCode)"
    Write-Host "Content: $($response.Content)"
} catch {
    Write-Error $_
    $streamReader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
    $errResp = $streamReader.ReadToEnd()
    Write-Host "Error Body:"
    Write-Host $errResp
}
